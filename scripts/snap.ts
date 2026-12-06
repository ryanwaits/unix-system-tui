// Drives the demo headlessly with tui's test app and writes each step's screen as an HTML page
// that looks like the terminal (half-block cells drawn as two colors), for visual QA.
//   bun scripts/snap.ts [outDir] [park | <dir>]   (default: this project)

import { mkdirSync, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { createTestApp } from "tui"
import { createDemo } from "../src/app.ts"
import { fsn } from "../src/fsn/app.ts"
import { screenHtml } from "./lib/screen.ts"

const COLUMNS = 240
const ROWS = 68
const out = process.argv[2] ?? "shots"
const target = process.argv[3] ?? fileURLToPath(new URL("..", import.meta.url))
const park = target === "park"
const demo = createDemo({ root: park ? "" : resolve(target), park })
mkdirSync(out, { recursive: true })

const app = createTestApp({ ...demo, columns: COLUMNS, rows: ROWS })

function snap(name: string) {
  writeFileSync(join(out, `${name}.html`), screenHtml(app, COLUMNS, ROWS))
  console.log(name, app.screen().at(-1))
}

/** Clicks the object just above a label (labels sit in front of what they name). */
function clickAbove(label: string, rowsUp = 2) {
  const at = app.find(label)
  if (!at) throw new Error(`label not on screen: ${label}`)
  app.click(at.x + Math.floor(label.length / 2), at.y - rowsUp)
}

const run = (ms: number) => {
  for (let t = 0; t < ms; t += 33) app.advance(33)
}

run(3000)
snap("01-home")
if (park) {
  clickAbove("Physical.Security", 1)
  run(2700)
  snap("02-security")
  fsn.go("/park/Systems/nedry/whte_rbt.obj")
  run(2200)
  app.press("enter")
  run(1500)
  snap("03-whte-rbt")
} else {
  // Into src/ (if any), then README.md selected and open, then Nedry on a secret (if any).
  // By path rather than by clicking labels: a wide repo's home view can be too far out to click.
  const root = `/${basename(resolve(target))}`
  const tryGo = (path: string) => {
    try {
      fsn.go(path)
      return true
    } catch {
      return false
    }
  }
  if (tryGo(`${root}/src`)) {
    run(2700)
    snap("02-src")
  }
  if (tryGo(`${root}/README.md`)) {
    run(2000)
    snap("03-readme-selected")
    app.press("enter")
    run(300)
    snap("04-readme-open")
    app.press("escape")
  }
  for (const name of [".env", ".env.local", "secrets.json"]) {
    if (!tryGo(`${root}/${name}`)) continue
    run(2000)
    app.press("enter")
    run(1500)
    snap("05-nedry")
    break
  }
}
