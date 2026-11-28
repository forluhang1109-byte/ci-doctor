#!/usr/bin/env python3
# render_demo.py — turn a recorded terminal typescript into video frames.
#
# Input: a `script` typescript (a real recorded run, not a simulation).
# Output: a directory of PNG frames (1280x720, dark terminal, monospace),
# which ffmpeg then assembles into demo.mp4. Frames reveal the terminal
# one line at a time, scrolling, so the video is a faithful playback of
# the recorded run.
#
# Usage:
#   python3 demo/render_demo.py <typescript> <frames-dir> <mp4-out>

import re
import sys
import os
from PIL import Image, ImageDraw, ImageFont

SRC = sys.argv[1] if len(sys.argv) > 1 else 'demo/demo-run.typescript'
OUTDIR = sys.argv[2] if len(sys.argv) > 2 else 'demo/frames'
OUTMP4 = sys.argv[3] if len(sys.argv) > 3 else 'demo/demo.mp4'

W, H = 1280, 720
BG = (18, 18, 20)
FG = (220, 220, 210)
DIM = (140, 140, 130)
GREEN = (110, 200, 120)
YELLOW = (220, 190, 90)
FONT_PATH = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'
FONT_SIZE = 17
LINE_H = 23
PAD = 24
FPS = 10

ANSI = re.compile(r'\x1b\[[0-9;]*[A-Za-z]|\x1b\][^\x07]*\x07|\x1b\([A-Z]')


def clean(text):
    """Strip ANSI escapes and the `script` header/footer lines."""
    text = ANSI.sub('', text)
    lines = []
    for ln in text.split('\n'):
        if ln.startswith('Script started') or ln.startswith('Script done'):
            continue
        ln = ln.replace('\r', '')
        lines.append(ln)
    while lines and not lines[0].strip():
        lines.pop(0)
    while lines and not lines[-1].strip():
        lines.pop()
    return lines


def color_for(line):
    if line.startswith('$ '):
        return GREEN
    if line.startswith('==='):
        return YELLOW
    if 'run completed' in line or line.startswith('report:') or line.startswith('trace:'):
        return GREEN
    return FG


def wrap(lines, max_chars):
    out = []
    for ln in lines:
        if len(ln) <= max_chars:
            out.append(ln)
        else:
            for i in range(0, len(ln), max_chars):
                out.append(ln[i:i + max_chars])
    return out


def draw_frame(visible_lines):
    img = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype(FONT_PATH, FONT_SIZE)
    d.text((PAD, 6), 'ci-doctor — one full unattended run (trigger to result)', fill=DIM, font=font)
    y = PAD + 8
    for ln in visible_lines:
        d.text((PAD, y), ln, fill=color_for(ln), font=font)
        y += LINE_H
    return img


def main():
    with open(SRC, 'r', errors='replace') as f:
        raw = f.read()
    lines = clean(raw)
    max_chars = (W - 2 * PAD) // 10
    lines = wrap(lines, max_chars)
    os.makedirs(OUTDIR, exist_ok=True)
    max_visible = (H - 2 * PAD) // LINE_H

    frames = []
    # Reveal lines one at a time (two frames per line, so 5 lines/sec at
    # 10 fps), showing the last max_visible lines each time. Then hold the
    # final frame for about three seconds.
    idx = 0
    total = len(lines)
    frame_no = 0
    while idx < total:
        idx += 1
        visible = lines[max(0, idx - max_visible):idx]
        for _ in range(2):
            img = draw_frame(visible)
            img.save(os.path.join(OUTDIR, f'f{frame_no:05d}.png'))
            frame_no += 1
    for _ in range(30):
        img = draw_frame(lines[max(0, total - max_visible):total])
        img.save(os.path.join(OUTDIR, f'f{frame_no:05d}.png'))
        frame_no += 1
    print(f'wrote {frame_no} frames to {OUTDIR} ({total} lines, ~{frame_no / FPS:.1f}s at {FPS}fps)')
    print(f'assemble with: ffmpeg -y -framerate {FPS} -i {OUTDIR}/f%05d.png -c:v libx264 -pix_fmt yuv420p {OUTMP4}')


if __name__ == '__main__':
    main()
