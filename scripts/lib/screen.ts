// A test app's screen as an HTML page that looks like the terminal: half-block cells as two
// colors, text in a monospace font. `card` frames it as a dark macOS terminal window, for docs.

import type { createTestApp, TestCell } from "tui"

type TestApp = ReturnType<typeof createTestApp>

function css(color: TestCell["fg"], fallback: string) {
  if (color === "default") return fallback
  if (typeof color === "number") return `#${color.toString(16).padStart(6, "0")}`
  return color
}

function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;")
}

export function screenHtml(app: TestApp, columns: number, rows: number, card?: { title: string }) {
  const lines: string[] = []
  for (let y = 0; y < rows; y++) {
    let row = ""
    for (let x = 0; x < columns; x++) {
      const cell = app.cell(x, y)
      const fg = css(cell.fg, "#ddd")
      const bg = css(cell.bg, "#05070a")
      const weight = cell.bold ? "font-weight:700;" : ""
      const slant = cell.italic ? "font-style:italic;" : ""
      if (cell.text === "▀") row += `<i style="background:linear-gradient(${fg} 50%,${bg} 50%)"></i>`
      else if (cell.text === "▄") row += `<i style="background:linear-gradient(${bg} 50%,${fg} 50%)"></i>`
      else row += `<i style="background:${bg};color:${fg};${weight}${slant}">${escapeHtml(cell.text || " ")}</i>`
    }
    lines.push(`<div class="row">${row}</div>`)
  }
  const screen = `<div class="screen">${lines.join("")}</div>`
  const style = `<style>
body{margin:0;background:#000}
.row{display:flex;height:16px}
i{font:13px/16px "SF Mono",Menlo,monospace;font-style:normal;width:8px;height:16px;overflow:hidden;white-space:pre;display:block}
${
  card
    ? `body{background:#000;min-height:100vh;display:flex;align-items:center;justify-content:center}
.card{border-radius:12px;overflow:hidden;background:#2a2a2c;border:1px solid #4a4a4d;box-shadow:inset 0 1px 0 rgba(255,255,255,.08);padding:0 6px 6px}
.bar{height:40px;display:flex;align-items:center;gap:8px;padding:0 8px}
.dot{width:12px;height:12px;border-radius:50%;box-shadow:inset 0 0 0 .5px rgba(0,0,0,.18)}
.side{width:15px;height:13px;margin-left:10px;border:1.5px solid #8e8e93;border-radius:3px;box-sizing:border-box;border-top-width:4px}
.tab{display:flex;align-items:center;gap:8px;margin-left:8px;height:26px;padding:0 14px 0 6px;min-width:220px;background:#3a3a3d;border:1px solid #4f4f53;border-radius:7px;font:12px -apple-system,BlinkMacSystemFont,sans-serif;color:#ececec}
.icon{width:18px;height:15px;border-radius:3px;background:#1c1c1e;color:#ddd;box-shadow:inset 0 0 0 1px #5a5a5e;font:bold 8px/15px Menlo,monospace;text-align:center}
.path{color:#98989d}
.screen{background:#05070a;border-radius:6px;padding:10px 12px;box-shadow:0 0 0 1px #000}`
    : ""
}
</style>`
  if (!card) return `<!doctype html><meta charset="utf-8">${style}${screen}`
  // The title as a terminal tab: the command, then where it runs (`fsn ~/jurassic-park`).
  const [command = "", ...rest] = card.title.split(" ")
  const dots = ["#ff5f57", "#febc2e", "#28c840"]
    .map((c) => `<span class="dot" style="background:${c}"></span>`)
    .join("")
  const tab = `<span class="tab"><span class="icon">&gt;_</span><b>${escapeHtml(command)}</b><span class="path">${escapeHtml(rest.join(" "))}</span></span>`
  const bar = `<div class="bar">${dots}<span class="side"></span>${tab}</div>`
  return `<!doctype html><meta charset="utf-8">${style}<div class="card">${bar}${screen}</div>`
}
