<h1 align="center">unix-system-tui</h1>

<p align="center">
  <b>“It's a UNIX system! I know this!”</b><br>
  <code>fsn</code>, the 3D file browser from <i>Jurassic Park</i> (1993), rebuilt in your terminal.<br>
  Fly over any project's folders, open its files, and don't touch the <code>.env</code>.
</p>

<p align="center">
  <img src="docs/jurassic-park-unix-demo.gif" alt="fsn in a terminal: hovering over the park's directory slabs, clicking Physical.Security and flying in, then spotlighting the Visitors_Center file" width="480">
</p>

<p align="center">
  Built with <a href="https://github.com/vercel-labs/tui"><b>tui</b></a> by Vercel Labs · TypeScript · Bun · no WebGL, no browser: just cells
</p>

---

## Quick start

Try it in any project, no install (needs [Bun](https://bun.sh)):

```sh
bunx github:ryanwaits/unix-system-tui          # fly over the current folder
bunx github:ryanwaits/unix-system-tui --park   # the park's file system, from the film
```

Or clone it:

```sh
git clone https://github.com/ryanwaits/unix-system-tui && cd unix-system-tui
bun install
bun start            # fly over this repo
bun start ~/code/app # …or any directory
bun start --park     # the park's file system, from the film
```

Use it anywhere as `fsn`:

```sh
bun link             # once, from this repo
cd ~/projects/site && fsn
```

> Fullscreen with a small font (11–13pt) looks best: more cells, more pixels.
> Needs [Bun](https://bun.sh) 1.2+ and a truecolor terminal with mouse support (Ghostty, iTerm2, kitty, WezTerm, Terminal.app).

## Controls

| | |
|---|---|
| **Click** a folder | fly to it |
| **Click** a file | spotlight it · click again or <kbd>Enter</kbd> to open |
| <kbd>↑</kbd> <kbd>↓</kbd> · <kbd>W</kbd> <kbd>S</kbd> | fly forward / back (hold) |
| <kbd>A</kbd> <kbd>D</kbd> | slide sideways along a row, like a drone |
| <kbd>←</kbd> <kbd>→</kbd> | turn: hold with forward to sweep an arc |
| <kbd>E</kbd> <kbd>C</kbd> · <kbd>PgUp</kbd> <kbd>PgDn</kbd> | climb / dive |
| Wheel | glide forward / back |
| <kbd>Esc</kbd> · right-click | back up a level · close a file |
| <kbd>h</kbd> | home |
| <kbd>q</kbd> | quit |

## What's in it

<table>
<tr>
<td width="50%"><img src="docs/hero.png" alt="fsn flying over this repo's src folder: salmon folder slabs, blue file blocks, cyan wires, a green sky"></td>
<td width="50%"><img src="docs/viewer.png" alt="A source file open in a window with line numbers, a salmon title bar and a blue footer"></td>
</tr>
<tr>
<td><b>Your project, in 3D.</b> Folders are slabs, files stand on them, taller for bigger files, as in SGI's fsn. Subfolders sit in rows behind, wired to their parent. <code>.git</code>, <code>node_modules</code> and your <code>.gitignore</code> stay out.</td>
<td><b>Open anything.</b> Code and text with line numbers, Markdown laid out by tui, binaries as a hex dump. Scroll with the wheel, <kbd>j</kbd>/<kbd>k</kbd> or <kbd>PgUp</kbd>/<kbd>PgDn</kbd>.</td>
</tr>
<tr>
<td><img src="docs/markdown.png" alt="This README rendered as Markdown inside fsn's file window"></td>
<td><img src="docs/nedry.png" alt="A .env file refused: 'YOU DIDN'T SAY THE MAGIC WORD!' fills a red window"></td>
</tr>
<tr>
<td><b>Markdown, in theme.</b> Headings, code, links and tables in fsn's colors.</td>
<td><b>Ah ah ah.</b> <code>.env*</code>, keys, and anything named secret, token, password or credential never open. Dennis Nedry answers instead, so a screen recording can't leak them.</td>
</tr>
</table>

### `--park`: the film

The park's file system from the scene, with names traced off the film's screens: `Physical.Security`, `Visitors_Center`, `personnel_19`, and, in `Systems/nedry`, `whte_rbt.obj`. You know what happens if you open that one.

<table>
<tr>
<td width="50%"><img src="docs/park.png" alt="The park from a drone's angle: the root slab, park, with its directories in a row across the horizon"></td>
<td width="50%"><img src="docs/security.png" alt="Physical.Security up close: file blocks named Armory, Chemical, T-Rex, Raptor_Pen, Visitors_Center"></td>
</tr>
</table>

## How it works

```
 disk / park ──▶ scene.ts ──────▶ raster.ts ───────────────▶ tui drawShader
 (files, sizes)  tidy-tree layout  3D: z-buffer, near clip,    ▀ half-blocks:
                 slabs + blocks    pick buffer (what's where)  2 pixels per cell
                                         │
                       mouse ──▶ pick ───┘──▶ fly / spotlight / open ──▶ viewer.ts
```

Flight has momentum: held keys (tui's `heldKeys`) steer a target speed and the camera eases toward it, so forward + turn sweeps the same smooth arcs as the film, and letting go glides to a stop. Every view is a drone's: low over the slab tops, looking down at an angle, never straight down, as fsn flew in the film. A light flight assist tips the gaze and eases the height toward the folder ahead, so it comes into view framed; it never turns or selects for you. Everything is drawn every frame from state, as tui intends: a small software rasterizer paints the scene into a pixel buffer, tui turns each pair of pixels into one half-block cell, and labels are real terminal text laid over the top. A frame takes a couple of milliseconds.

| Path | What |
|---|---|
| [`src/fsn/scene.ts`](src/fsn/scene.ts) | file tree from disk (gitignore-aware, capped for big repos) or the film's park; fsn layout |
| [`src/fsn/raster.ts`](src/fsn/raster.ts) | software rasterizer: flat-shaded polygons and lines, depth and pick buffers |
| [`src/fsn/app.ts`](src/fsn/app.ts) | camera flights, picking, labels, controls |
| [`src/fsn/viewer.ts`](src/fsn/viewer.ts) | the file window: text, Markdown, hex, Nedry |
| [`src/app.ts`](src/app.ts) · [`src/main.ts`](src/main.ts) | the app: fsn plus the viewer · the `fsn` command |

## Development

```sh
bun run typecheck                 # tsc
bun scripts/snap.ts shots [dir]   # drive the app headlessly (tui's createTestApp), write each step as HTML
bun run shots                     # regenerate docs/*.png (needs agent-browser)
bun run demo                      # film docs/jurassic-park-unix-demo.gif + jurassic-park-unix-demo.mp4: a scripted flight (agent-browser, ffmpeg)
```

[`ref/CONTACT_SHEET.md`](ref/CONTACT_SHEET.md) has the beat-by-beat breakdown of the scene this was built from. The film stills themselves aren't in the repo; `ref/extract-ui.sh` rebuilds them from your own copy of the clip.

## Credits

- [**tui**](https://github.com/vercel-labs/tui) by Vercel Labs: the terminal app library this runs on.
- **fsn** (File System Navigator) by Silicon Graphics, 1992: the real software in the scene.
- *Jurassic Park* (1993): Universal Pictures and Amblin Entertainment. This is a fan tribute, not affiliated with or endorsed by anyone involved.

[MIT](LICENSE)
