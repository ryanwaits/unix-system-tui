#!/usr/bin/env bash
# Curated screens-only contact sheet, grouped by beat, plus full-res HUD detail stills.
set -euo pipefail
cd "$(dirname "$0")"
F=/System/Library/Fonts/Menlo.ttc
rm -rf frames/curated && mkdir -p frames/curated
i=0
add(){ i=$((i+1)); magick "$1" -resize 640x -font "$F" -gravity NorthWest -fill '#7fffd4' -undercolor '#000c' -pointsize 20 -annotate +6+6 " $2 " "frames/curated/$(printf %02d $i).jpg"; }
add frames/labeled/043.jpg     "0 establishing: SGI + fsn"
add frames/ui-labeled/0525.jpg "1 fsn root /park, wires + grid"
add frames/ui-labeled/0540.jpg "1 'park' label, crosshair"
add frames/ui-labeled/0640.jpg "2 flyover: dirs on horizon"
add frames/ui-labeled/0660.jpg "2 'zoology', file tiles on lid"
add frames/ui-labeled/0725.jpg "3 in dir: file tiles, green=sel"
add frames/ui-labeled/0740.jpg "3 personnel_19 / access_8"
add frames/ui-labeled/0775.jpg "4 'physical.security' label"
add frames/ui-labeled/0785.jpg "4 spotlight cone on file"
add frames/ui-labeled/0865.jpg "5 Pharmaceutical / Visitors Ctr"
add frames/ui-labeled/0875.jpg "5 spotlight + Video, click"
add frames/ui-labeled/0900.jpg "6 lock app: island map"
add frames/ui-labeled/0905.jpg "6 floorplan: red UNLOCKED"
add frames/ui-labeled/0950.jpg "6 doors flip green SECURED"
add frames/ui-labeled/0970.jpg "6 SYSTEM SECURED banner"
montage -font "$F" frames/curated/*.jpg -tile 3x -geometry +4+4 -background '#111' sheets/sheet-02-screens.jpg
mkdir -p frames/detail
for t in 74.0 78.5 87.5 90.5 97.0; do
  ffmpeg -v error -y -ss "$t" -i clip/full.mp4 -frames:v 1 "frames/detail/t${t}.png"
done
ls sheets frames/detail
