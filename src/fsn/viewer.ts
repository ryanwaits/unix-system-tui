// What opening a file shows: a window over the 3D scene in fsn's colors. Text gets line numbers,
// Markdown is laid out by tui, binaries get a hex dump, and secrets get Dennis Nedry.

import { closeSync, lstatSync, openSync, readSync } from "node:fs"
import { extname } from "node:path"
import {
  createMarkdown,
  defaultTheme,
  drawLines,
  type Frame,
  fill,
  type Key,
  type Line,
  matchesShortcut,
  type Rect,
  type Theme,
  text,
} from "tui"
import type { FsNode } from "./scene.ts"
import { pathOf } from "./scene.ts"

// fsn's palette (see app.ts), for the window's chrome.
const SLAB: `#${string}` = "#d9646c"
const BLOCK: `#${string}` = "#5cb8ea"
const BODY: `#${string}` = "#05070a"
const INK: `#${string}` = "#cfeffa"
const GUTTER: `#${string}` = "#3d7480"
const WIRE: `#${string}` = "#4fe3d0"
const RED: `#${string}` = "#e5544b"

const MOST_BYTES = 256 * 1024
const MOST_LINES = 4000

type View =
  | { kind: "text"; lines: string[] }
  | { kind: "markdown"; source: string }
  | { kind: "hex"; bytes: Uint8Array }
  | { kind: "note"; lines: string[] }
  | { kind: "nedry"; since: number }

let file: FsNode | null = null
let content: View | null = null
let offset = 0
let clock = 0
let window: Rect = { x: 0, y: 0, columns: 0, rows: 0 }

/** Secrets never open, on screen or in a recording: Nedry stands in for them. */
function secret(node: FsNode) {
  const name = node.name.toLowerCase()
  return (
    name === "whte_rbt.obj" ||
    name.startsWith(".env") ||
    /\.(pem|key|p12|pfx|keystore)$/.test(name) ||
    /^id_(rsa|ed25519|ecdsa)/.test(name) ||
    /(secret|credential|password|token)/.test(name)
  )
}

function load(node: FsNode, now: number): View {
  if (secret(node)) return { kind: "nedry", since: now }
  if (!node.path) {
    // The park's files, and "+N more" stand-ins, have nothing on disk.
    return node.name.startsWith("+")
      ? {
          kind: "note",
          lines: ["", `  ${node.name} files here.`, "", "  fsn shows the first few; your shell has the rest."],
        }
      : { kind: "note", lines: parkNote(node) }
  }
  let size = 0
  try {
    const stat = lstatSync(node.path)
    size = stat.size
    if (stat.isSymbolicLink())
      return { kind: "note", lines: ["", "  A symbolic link. fsn doesn't follow links out of the tree."] }
  } catch {
    return { kind: "note", lines: ["", "  Gone: it was deleted after fsn looked."] }
  }
  const bytes = readHead(node.path, Math.min(size, MOST_BYTES))
  // A NUL byte in the first 8 KB: treat it as binary.
  if (bytes.subarray(0, 8192).includes(0)) return { kind: "hex", bytes: bytes.subarray(0, 4096) }
  const source =
    new TextDecoder().decode(bytes) + (size > MOST_BYTES ? `\n… ${formatSize(size - MOST_BYTES)} more` : "")
  if ([".md", ".mdx", ".markdown"].includes(extname(node.name).toLowerCase()))
    return { kind: "markdown", source: withoutHtml(source) }
  return { kind: "text", lines: source.split("\n").slice(0, MOST_LINES) }
}

/**
 * GitHub READMEs mix in HTML (centered headers, images, tables) that a terminal Markdown renderer
 * shows raw: keep images as their alt text, breaks as line breaks, and drop the other tags.
 * Fenced code is left alone.
 */
function withoutHtml(source: string) {
  return source
    .split(/(```[\s\S]*?```)/)
    .map((part, i) =>
      i % 2
        ? part
        : part
            .replace(/<img\b[^>]*\balt="([^"]*)"[^>]*>/gi, "[image: $1]")
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/?(h[1-6])\b[^>]*>/gi, (_, tag: string, offset: number, all: string) =>
              all[offset + 1] === "/" ? "\n" : `\n${"#".repeat(Number(tag[1]))} `,
            )
            .replace(/<\/?[a-z][^>]*>/gi, ""),
    )
    .join("")
}

function readHead(path: string, length: number) {
  const buffer = new Uint8Array(length)
  const fd = openSync(path, "r")
  try {
    readSync(fd, buffer, 0, length, 0)
  } finally {
    closeSync(fd)
  }
  return buffer
}

function parkNote(node: FsNode) {
  return [
    "",
    `  ${pathOf(node)}`,
    "",
    "  status ........ ONLINE",
    "  fence ......... 10,000 volts",
    `  last check .... ${(node.name.length * 7) % 24}:${String((node.name.length * 13) % 60).padStart(2, "0")}`,
    "",
    "  It's a UNIX system. You know this.",
  ]
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

// ── drawing ──────────────────────────────────────────────────────────────────────────────────────

const markdownTheme: Theme = {
  ...defaultTheme,
  heading: { fg: WIRE, bg: BODY, bold: true },
  code: { fg: BLOCK, bg: BODY },
  link: { fg: WIRE, bg: BODY, underline: true },
  primary: { fg: SLAB, bg: BODY, bold: true },
  muted: { fg: GUTTER, bg: BODY },
  border: { fg: GUTTER, bg: BODY },
}

/** Lines of the body, laid out for `columns`; their count drives scrolling. */
function bodyLines(frame: Frame, columns: number): Line[] | string[] {
  if (!content) return []
  if (content.kind === "markdown") return createMarkdown(frame.styles, markdownTheme).lines(content.source, columns)
  if (content.kind === "text") {
    const width = String(content.lines.length).length
    return content.lines.map((line, i) => `${String(i + 1).padStart(width)}  ${line.replace(/\t/g, "  ")}`)
  }
  if (content.kind === "hex") {
    const rows: string[] = []
    for (let at = 0; at < content.bytes.length; at += 16) {
      const chunk = content.bytes.subarray(at, at + 16)
      const hex = Array.from(chunk, (b) => b.toString(16).padStart(2, "0")).join(" ")
      const ascii = Array.from(chunk, (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : ".")).join("")
      rows.push(`${at.toString(16).padStart(8, "0")}  ${hex.padEnd(47)}  ${ascii}`)
    }
    return rows
  }
  if (content.kind === "note") return content.lines
  // Nedry: the line fills the screen, one more every tick, as in the film.
  const count = Math.floor((clock - content.since) / 70)
  return Array.from({ length: count }, () => "YOU DIDN'T SAY THE MAGIC WORD!")
}

function view(frame: Frame) {
  clock = frame.time
  if (!file || !content) return
  const W = frame.rect.columns
  const H = frame.rect.rows
  const columns = Math.min(W - 4, Math.max(60, Math.floor(W * 0.72)))
  const rows = Math.max(10, Math.floor(H * 0.8))
  window = { x: Math.floor((W - columns) / 2), y: Math.floor((H - rows) / 2), columns, rows }
  const nedry = content.kind === "nedry"
  const chrome = nedry ? RED : SLAB

  // A drop shadow, the title bar, the body, the footer.
  fill(frame.cells, { x: window.x + 2, y: window.y + 1, columns, rows }, frame.styles.style({ bg: "#000000" }))
  fill(frame.cells, { x: window.x, y: window.y, columns, rows: 1 }, frame.styles.style({ bg: chrome }))
  const body = { x: window.x, y: window.y + 1, columns, rows: rows - 2 }
  fill(frame.cells, body, frame.styles.style({ bg: BODY }))
  const footerY = window.y + rows - 1
  fill(frame.cells, { x: window.x, y: footerY, columns, rows: 1 }, frame.styles.style({ bg: nedry ? RED : BLOCK }))

  const size = file.size === undefined ? "" : `  ${formatSize(file.size)}`
  const title = nedry ? ` ▣ ${pathOf(file)}  PERMISSION DENIED` : ` ▣ ${pathOf(file)}${size}`
  text(frame, window.x, window.y, title.slice(0, columns - 4), { fg: "#000000", bg: chrome, bold: true })
  text(frame, window.x + columns - 3, window.y, " ✕ ", { fg: "#000000", bg: chrome, bold: true })

  const inner = { x: body.x + 2, y: body.y + 1, columns: body.columns - 4, rows: body.rows - 2 }
  const lines = bodyLines(frame, inner.columns)
  const most = Math.max(0, lines.length - inner.rows)
  // Nedry's lines scroll up as they pile in; everything else scrolls by hand.
  if (nedry) offset = most
  offset = Math.max(0, Math.min(offset, most))
  if (content.kind === "markdown") {
    drawLines(frame, inner, lines as Line[], offset)
    // Plain Markdown text uses the terminal's own background; keep the body's.
    const bodyStyle = frame.styles.style({ fg: INK, bg: BODY })
    for (let y = inner.y; y < inner.y + inner.rows; y++) {
      for (let x = inner.x; x < inner.x + inner.columns; x++) {
        const at = y * frame.cells.columns + x
        if (frame.cells.styles[at] === 0) frame.cells.styles[at] = bodyStyle
      }
    }
  } else {
    const gutter = content.kind === "text" ? String((content as { lines: string[] }).lines.length).length + 2 : 0
    ;(lines as string[]).slice(offset, offset + inner.rows).forEach((line, i) => {
      const y = inner.y + i
      if (nedry) {
        text(frame, inner.x, y, line.slice(0, inner.columns), {
          fg: i % 2 ? "#ff8a80" : "#ffffff",
          bg: BODY,
          bold: true,
        })
        return
      }
      if (gutter) text(frame, inner.x, y, line.slice(0, gutter), { fg: GUTTER, bg: BODY })
      text(frame, inner.x + gutter, y, line.slice(gutter, gutter + inner.columns - gutter), {
        fg: content?.kind === "hex" ? BLOCK : INK,
        bg: BODY,
      })
    })
  }

  // A scroll bar in the wire color, when there's more than fits.
  if (most > 0 && !nedry) {
    const barRows = Math.max(1, Math.round((inner.rows * inner.rows) / lines.length))
    const barY = inner.y + Math.round((offset / most) * (inner.rows - barRows))
    for (let i = 0; i < barRows; i++) text(frame, body.x + body.columns - 1, barY + i, "▐", { fg: WIRE, bg: BODY })
  }

  const kind = { text: "text", markdown: "markdown", hex: "binary · hex", note: "fsn", nedry: "ah ah ah" }[content.kind]
  const hint = nedry ? " ah ah ah · Esc close " : ` ${kind} · ↑↓ wheel scroll · Esc close `
  text(frame, window.x, footerY, hint.slice(0, columns), { fg: "#000000", bg: nedry ? RED : BLOCK, bold: true })
  const quip = nedry
    ? "access: main program · access: main security · access: main program grid"
    : "It's a UNIX system! I know this!"
  if (hint.length + quip.length + 2 < columns) {
    text(frame, window.x + columns - quip.length - 1, footerY, quip, {
      fg: "#000000",
      bg: nedry ? RED : BLOCK,
      italic: true,
    })
  }
}

function keys(key: Key): boolean {
  if (key.name === "mouse" && key.mouse) {
    const { x, y, action, button } = key.mouse
    if (action === "scroll-up") offset -= 3
    else if (action === "scroll-down") offset += 3
    else if (action === "press" && button === "left") {
      const inside = x >= window.x && x < window.x + window.columns && y >= window.y && y < window.y + window.rows
      // The ✕, or a click outside the window, closes it.
      if (!inside || (y === window.y && x >= window.x + window.columns - 3)) close()
    } else if (action === "press" && button === "right") close()
    return true
  }
  const page = Math.max(1, window.rows - 4)
  if (matchesShortcut(key, "escape") || matchesShortcut(key, "backspace")) close()
  else if (matchesShortcut(key, "up") || matchesShortcut(key, "k")) offset -= 1
  else if (matchesShortcut(key, "down") || matchesShortcut(key, "j")) offset += 1
  else if (matchesShortcut(key, "pageup")) offset -= page
  else if (matchesShortcut(key, "pagedown") || matchesShortcut(key, "space")) offset += page
  else if (matchesShortcut(key, "home")) offset = 0
  else if (matchesShortcut(key, "end")) offset = Number.MAX_SAFE_INTEGER
  else return false
  return true
}

function open(node: FsNode, now: number) {
  file = node
  content = load(node, now)
  offset = 0
}

function close() {
  file = null
  content = null
}

export const viewer = { open, close, view, keys, isOpen: () => file !== null }
