# Contact sheet — "It's a UNIX system!" (JP, 1993)

Source: https://youtu.be/JOeY07qKU9c, 0:43–1:37. The clip, frames and sheets are local only
(gitignored): film stills aren't ours to ship. To rebuild them:

```sh
yt-dlp -f "bv*[height<=1080]+ba/b" --merge-output-format mp4 -o ref/clip/full.mp4 "https://youtu.be/JOeY07qKU9c"
ref/extract-ui.sh && ref/build-sheet-screens.sh
```

| Sheet | What |
|---|---|
| `sheets/sheet-01-every2s.jpg` | every 2s, whole scene incl. cutaways |
| `sheets/triage-ui.jpg` | 2fps in screen-heavy windows |
| `sheets/sheet-02-screens.jpg` | curated: screens only, numbered by beat |
| `frames/detail/*.png` | full-res stills for text/HUD reading |


## Beats

| # | Time | Screen | TUI recreation |
|---|---|---|---|
| 0 | 0:43 | SGI Crimson running fsn | intro title / boot |
| 1 | 0:52 | fsn root `park`, cyan wires fan out to dirs, horizontal floor lines, `+` crosshair | braille canvas: perspective floor + wires |
| 2 | 1:03 | flyover, dir blocks on horizon; `zoology` label lying flat on floor | camera spring toward target dir |
| 3 | 1:12 | inside dir: salmon platform, blue file tiles, green = selected; `access_8`, `personnel_19` | grid of tiles, arrow keys move selection |
| 4 | 1:17 | `physical.security` label; yellow wire; spotlight cone on file | spotlight = translucent cone over tile |
| 5 | 1:26 | files `Video`, `Visitors_Center`, `Pharmaceutical`, `T-Rex`, `Perimeter` | `--park` mode's file names |

## Visual vocabulary

- **fsn palette:** black floor, teal-green sky gradient, salmon `#e8716b`-ish platforms, sky-blue `#5cc8e8`-ish file blocks, cyan wire lines, green selected, cream spotlight.
- **fsn labels:** thin vector font laid flat in perspective (`park`, `zoology`, `physical.security`).

The scene's next screen (the door-lock app, 1:30) was built, then cut: this is about fsn.
