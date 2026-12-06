// The demo film: the park from a drone's angle, as in the scene. Opens still over the row, then
// Physical.Security clicked and flown into, and Visitors_Center spotlit. Drives the app headlessly at 20fps,
// writes each frame as a terminal card, screenshots them with agent-browser, and encodes
// docs/jurassic-park-unix-demo.mp4 + docs/jurassic-park-unix-demo.gif with ffmpeg.
//   bun run demo        (needs agent-browser and ffmpeg on PATH, run outside any sandbox)

import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { createTestApp } from "tui"
import { createDemo } from "../src/app.ts"
import { fsn } from "../src/fsn/app.ts"
import { screenHtml } from "./lib/screen.ts"

// Portrait, like a phone-height terminal window: it fills more of the feed on X.
const COLUMNS = 96
const ROWS = 66
const FPS = 20
const STEP = 1000 / FPS
const TITLE = "fsn ~/jurassic-park"
const repo = fileURLToPath(new URL("..", import.meta.url))
const docs = join(repo, "docs")
const pages = mkdtempSync(join(tmpdir(), "fsn-demo-"))

const app = createTestApp({ ...createDemo({ root: "", park: true }), columns: COLUMNS, rows: ROWS })
let frames = 0
/** Off for the pre-roll: the app moves on, but no frames are kept. */
let recording = true
let pointer: { x: number; y: number } | null = null

/** One frame of film: the app moves on a step, and the screen is kept. */
function frame(held: string[] = []) {
  for (const key of held) app.press(key)
  app.advance(STEP)
  if (!recording) return
  writeFileSync(
    join(pages, `${String(frames++).padStart(4, "0")}.html`),
    screenHtml(app, COLUMNS, ROWS, { title: TITLE }),
  )
}

const hold = (seconds: number, ...keys: string[]) => {
  for (let i = 0; i < seconds * FPS; i++) frame(keys)
}

/** Mouse motion with no button, as a terminal tracking all motion sends it (1-based cells). */
function moveTo(x: number, y: number) {
  pointer = { x, y }
  app.input(`\x1b[<35;${Math.round(x) + 1};${Math.round(y) + 1}M`)
}

/** Where a node of the park (`Zoology/Paddocks`) shows on screen: a cell where the pointer picks it. */
function target(path: string) {
  const at = fsn.where(`/park/${path}`)
  if (!at) throw new Error(`demo: ${path} isn't on screen at frame ${frames}`)
  return at
}

/**
 * Glides the pointer over `seconds`, easing in and out, onto a cell or a node of the park; a node
 * is re-found every frame, so the pointer stays on it while the view moves. `keys` are held.
 */
function glide(to: string | { x: number; y: number }, seconds: number, ...keys: string[]) {
  const from = pointer ?? { x: COLUMNS * 0.6, y: ROWS * 0.85 }
  const count = Math.max(1, Math.round(seconds * FPS))
  for (let i = 1; i <= count; i++) {
    const at = typeof to === "string" ? target(to) : to
    const t = i / count
    const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
    moveTo(from.x + (at.x - from.x) * e, from.y + (at.y - from.y) * e)
    frame(keys)
  }
}

/** Glides onto a node and clicks it, still holding `keys`: a click mid-flight hands the camera to fsn. */
function clickOn(path: string, seconds: number, ...keys: string[]) {
  glide(path, seconds, ...keys)
  // Re-aimed on the frame it clicks: in flight, what was under the pointer a moment ago has moved.
  const at = target(path)
  moveTo(at.x, at.y)
  app.click(at.x, at.y)
}

// Pre-roll, not filmed: the opening glide in, then along the row to Physical.Security, and settle.
recording = false
hold(3.4)
hold(2.6, "a")
hold(1.6)
moveTo(COLUMNS * 0.3, ROWS * 0.62)
hold(1.2, "d")
glide("Research", 1.4, "d")
glide("Physical.Security", 1.6, "d")
hold(1.2)
recording = true
// 1 · A still moment over the row, the pointer resting on Physical.Security; then the click.
hold(1.0)
clickOn("Physical.Security", 0.4)
hold(3.0)
// 2 · Visitors_Center: the spotlight. The pointer steps down, out of the beam, onto the slab's face.
clickOn("Physical.Security/Visitors_Center", 0.8)
glide({ x: COLUMNS * 0.62, y: ROWS * 0.84 }, 1.0)
hold(2.4)
console.log(`${frames} frames (${(frames / FPS).toFixed(1)}s)`)
// `--dry` checks the choreography (every target on screen) without filming it.
if (process.argv.includes("--dry")) {
  console.log(pages)
  process.exit(0)
}

// Each card, screenshotted, then encoded.
const shots = join(pages, "png")
mkdirSync(shots, { recursive: true })
const browser = process.env.AGENT_BROWSER ?? "agent-browser"
execFileSync(browser, ["set", "viewport", String(COLUMNS * 8 + 80), String(ROWS * 16 + 110)])
for (let i = 0; i < frames; i++) {
  const name = String(i).padStart(4, "0")
  execFileSync(browser, ["open", `file://${join(pages, `${name}.html`)}`])
  execFileSync(browser, ["screenshot", join(shots, `${name}.png`)])
}
execFileSync(browser, ["close"])

const input = ["-y", "-v", "error", "-framerate", String(FPS), "-i", join(shots, "%04d.png")]
// Encoded to play anywhere (QuickTime, X, browsers): H.264 Main, yuv420p, index at the front.
execFileSync("ffmpeg", [
  ...input,
  ...["-c:v", "libx264", "-profile:v", "main", "-level", "4.0", "-pix_fmt", "yuv420p", "-crf", "16"],
  ...["-r", "30", "-movflags", "+faststart", join(docs, "jurassic-park-unix-demo.mp4")],
])
execFileSync("ffmpeg", [
  ...input,
  "-vf",
  "scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=none",
  join(docs, "jurassic-park-unix-demo.gif"),
])
console.log(`wrote ${join(docs, "jurassic-park-unix-demo.mp4")} and jurassic-park-unix-demo.gif`)
