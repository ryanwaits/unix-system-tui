// The README's screenshots: drives the demo headlessly, writes each moment as a macOS-style
// terminal card (HTML), then screenshots the cards with agent-browser into docs/.
//   bun run shots        (needs agent-browser on PATH, run outside any sandbox)

import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { createTestApp } from "tui"
import { createDemo, type DemoOptions } from "../src/app.ts"
import { fsn } from "../src/fsn/app.ts"
import { screenHtml } from "./lib/screen.ts"

const COLUMNS = 150
const ROWS = 42
const repo = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "")
const docs = join(repo, "docs")
const pages = mkdtempSync(join(tmpdir(), "fsn-shots-"))
mkdirSync(docs, { recursive: true })

/** A small made-up app to fly over: Markdown, code, a binary, and a .env for Nedry to guard. */
function fixture() {
  const root = join(mkdtempSync(join(tmpdir(), "fsn-fixture-")), "acme-app")
  const files: Record<string, string> = {
    "README.md": "# acme-app\n\nThe **acme** storefront.\n",
    "package.json": '{ "name": "acme-app", "private": true }\n',
    ".env": "DATABASE_URL=postgres://demo:demo@localhost/acme\n",
    "src/app/page.tsx": "export default function Page() {\n  return <h1>acme</h1>\n}\n",
    "src/app/layout.tsx": "export default function Layout({ children }) {\n  return children\n}\n",
    "src/lib/cart.ts": "export const cart = []\n".repeat(30),
    "src/lib/db.ts": "export const db = {}\n".repeat(60),
  }
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true })
    writeFileSync(join(root, path), body)
  }
  return root
}

function session(options: DemoOptions) {
  const app = createTestApp({ ...createDemo(options), columns: COLUMNS, rows: ROWS })
  const run = (ms: number) => {
    for (let t = 0; t < ms; t += 33) app.advance(33)
  }
  const shot = (name: string, title: string) => {
    writeFileSync(join(pages, `${name}.html`), screenHtml(app, COLUMNS, ROWS, { title }))
    console.log("·", name)
  }
  run(3000)
  return { app, run, shot }
}

// This repo: src/, a file open, and the README read inside fsn.
{
  const { app, run, shot } = session({ root: repo, park: false })
  const title = "fsn ~/projects/unix-system-tui"
  fsn.go("/unix-system-tui/src")
  run(2700)
  shot("hero", title)
  fsn.go("/unix-system-tui/src/fsn")
  run(2700)
  fsn.go("/unix-system-tui/src/fsn/raster.ts")
  run(2200)
  app.press("enter")
  run(100)
  shot("viewer", title)
  app.press("escape")
  fsn.go("/unix-system-tui/README.md")
  run(2200)
  app.press("enter")
  run(100)
  shot("markdown", title)
}

// Nedry, guarding a .env.
{
  const { app, run, shot } = session({ root: fixture(), park: false })
  fsn.go("/acme-app/.env")
  run(2200)
  app.press("enter")
  run(1600)
  shot("nedry", "fsn ~/projects/acme-app")
}

// The film's park, and Physical.Security up close.
{
  const { run, shot } = session({ root: "", park: true })
  const title = "fsn --park"
  shot("park", title)
  fsn.go("/park/Physical.Security")
  run(2700)
  shot("security", title)
}

// Each card, screenshotted at its own size.
const browser = process.env.AGENT_BROWSER ?? "agent-browser"
const width = COLUMNS * 8 + 24 + 96
const height = ROWS * 16 + 20 + 34 + 96
execFileSync(browser, ["set", "viewport", String(width), String(height)])
for (const name of ["hero", "viewer", "markdown", "nedry", "park", "security"]) {
  execFileSync(browser, ["open", `file://${join(pages, `${name}.html`)}`])
  execFileSync(browser, ["screenshot", join(docs, `${name}.png`)])
}
execFileSync(browser, ["close"])
console.log(`wrote ${docs}/*.png`)
