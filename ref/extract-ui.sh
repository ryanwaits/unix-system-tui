#!/usr/bin/env bash
# Frames from the clip (ref/clip/full.mp4), labeled with timestamps: one every 2s over the whole
# scene (sheet 01), and 2fps in the windows where the screens are on camera (sheets 02 and triage).
set -euo pipefail
cd "$(dirname "$0")"
F=/System/Library/Fonts/Menlo.ttc
mkdir -p frames/every2s frames/labeled frames/ui frames/ui-labeled sheets

ffmpeg -v error -y -ss 43 -to 97 -i clip/full.mp4 -vf "fps=1/2,scale=960:-2" frames/every2s/t%03d.jpg
i=0
for f in frames/every2s/t*.jpg; do
  t=$((43 + i * 2))
  magick "$f" -resize 480x -font "$F" -gravity SouthEast -fill white -undercolor '#000a' \
    -pointsize 22 -annotate +6+6 " $(printf "%d:%02d" $((t / 60)) $((t % 60))) " "frames/labeled/$(printf %03d $t).jpg"
  i=$((i + 1))
done
montage -font "$F" frames/labeled/*.jpg -tile 4x -geometry +4+4 -background '#111' sheets/sheet-01-every2s.jpg
for w in "51 56" "61 67" "72 75" "76 79" "85 89" "89 98"; do
  read -r a b <<<"$w"
  ffmpeg -v error -y -ss "$a" -to "$b" -i clip/full.mp4 -vf fps=2 "frames/ui/w${a}_%02d.png"
done
for f in frames/ui/*.png; do
  base=$(basename "$f" .png); s=${base#w}; s0=${s%_*}; n=$((10#${s#*_}))
  t10=$(( s0*10 + (n-1)*5 ))
  lbl=$(printf "%d:%02d.%d" $((t10/600)) $(((t10/10)%60)) $((t10%10)))
  magick "$f" -resize 640x -font "$F" -gravity SouthEast -fill white -undercolor '#000a' \
    -pointsize 22 -annotate +6+6 " $lbl " "frames/ui-labeled/$(printf %04d $t10).jpg"
done
montage -font "$F" frames/ui-labeled/*.jpg -tile 6x -geometry 320x180+3+3 -background '#111' sheets/triage-ui.jpg
