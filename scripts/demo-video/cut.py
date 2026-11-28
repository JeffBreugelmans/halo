#!/usr/bin/env python3
"""
Cut the Halo demo video from real footage (glasses POV filmed with a phone
through the lens, and a screen recording of the tracker page) plus clips
rendered by render.py. The footage is never part of the repo.

  python3 scripts/demo-video/cut.py --footage DIR --clips DIR [--clips2 DIR]
      --version A|B|C|S --out OUT.mp4 [--keep TMP] [--still]

  DIR (footage): IMG_5818.mp4 ... IMG_5821.mp4, pairing-pov-720w.mp4,
                 laptop-1080p.mp4 (1810x1080 tracker page)
  --clips:  render.py's clips/ folder; --clips2 is searched first (re-renders)

Segment kinds:
  glass   portrait phone footage on the left half, the story on the right
  laptop  the tracker page's panels (HUD preview, webcam, wall map, stats)
  clip    a rendered clip (already 1920x1080, captions burned in)
  card    a text slide
Output: 1920x1080, 30 fps, H.264, silent (music goes on in the editor).
"""
import argparse, json, os, shutil, subprocess, sys, tempfile, textwrap
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H, FPS = 1920, 1080, 30
FONTS = Path('/usr/share/fonts/opentype/inter')
GREEN = (77, 255, 122)
INK = (229, 237, 233)
MUTED = (146, 162, 155)
BG = (8, 12, 10)
REAL_GLASS = 'REAL · G2 display, filmed through the lens'
REAL_LAPTOP = 'REAL · the tracker page on my laptop, paired with the glasses'
OUTDOOR = 'colorbalance=rs=-0.14:gs=0.04:bs=-0.03:rm=-0.12:gm=0.06:bm=-0.02,eq=saturation=0.85'


def font(name, size):
    return ImageFont.truetype(str(FONTS / f'{name}.otf'), size)


F_KICK = font('Inter-SemiBold', 26)
F_HEAD = font('InterDisplay-SemiBold', 62)
F_HEAD_S = font('InterDisplay-SemiBold', 50)
F_BODY = font('Inter-Regular', 34)
F_PILL = font('Inter-Medium', 22)
F_CAP = font('Inter-Medium', 38)
F_BIG = font('InterDisplay-Medium', 50)


def wrap(draw, text, f, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if draw.textlength(t, font=f) <= width or not cur:
            cur = t
        else:
            lines.append(cur); cur = w
    if cur:
        lines.append(cur)
    return lines


def pill(d, x, y, text, color=GREEN):
    tw = d.textlength(text, font=F_PILL)
    d.rounded_rectangle([x, y, x + tw + 36, y + 42], radius=21, fill=(8, 12, 10, 200), outline=color + (255,), width=2)
    d.text((x + 18, y + 8), text, font=F_PILL, fill=color + (255,))


def text_block(kicker, head, lines, width, small=False, big=False):
    """Lay out kicker / head / body lines; returns [(kind, line, y, font, color, idx)], total height."""
    probe = ImageDraw.Draw(Image.new('RGBA', (1, 1)))
    out, y = [], 0
    hf = F_HEAD_S if small else F_HEAD
    if kicker:
        out.append(('k', kicker.upper(), y, F_KICK, GREEN, -1)); y += 52
    if head:
        for ln in wrap(probe, head, hf, width):
            out.append(('h', ln, y, hf, INK, -1)); y += int(hf.size * 1.18)
        y += 26
    bf, bc, bh = (F_BIG, INK, 64) if big else (F_BODY, MUTED, 48)
    for i, (_, body) in enumerate(lines):
        for ln in wrap(probe, body, bf, width):
            out.append(('b', ln, y, bf, bc, i)); y += bh
        y += 18 if big else 14
    return out, y


def layers(tmp, name, base_draw, kicker, head, lines, x, y0, width, center_y=None, small=False, big=False):
    """Write the static layer (base_draw + kicker + head) and one PNG per timed body line."""
    items, total = text_block(kicker, head, lines, width, small, big)
    top = (center_y - total // 2) if center_y is not None else y0
    base = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(base)
    base_draw(d)
    timed = [Image.new('RGBA', (W, H), (0, 0, 0, 0)) for _ in lines]
    for kind, ln, y, f, col, i in items:
        target = d if i < 0 else ImageDraw.Draw(timed[i])
        if kind == 'k':
            target.text((x, top + y), ln, font=f, fill=col + (255,), spacing=0)
        else:
            target.text((x, top + y), ln, font=f, fill=col + (255,))
    paths = [tmp / f'{name}-base.png']
    base.save(paths[0])
    for i, im in enumerate(timed):
        p = tmp / f'{name}-l{i}.png'; im.save(p); paths.append(p)
    return paths


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        sys.exit(f'ffmpeg failed:\n{" ".join(map(str, cmd))}\n{r.stderr[-3000:]}')


def encode_args(dur):
    fo = max(0.0, dur - 0.2)
    return f'fade=in:st=0:d=0.2,fade=out:st={fo:.3f}:d=0.2,format=yuv420p', [
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-r', str(FPS), '-an', '-movflags', '+faststart']


def overlay_chain(start_label, pngs, times, first_input):
    """Overlay base + timed PNG layers (inputs first_input..) onto start_label."""
    parts, cur = [], start_label
    for k, p in enumerate(pngs):
        idx = first_input + k
        if k == 0:
            src = f'[{idx}:v]'
        else:
            t = times[k - 1]
            parts.append(f'[{idx}:v]format=rgba,fade=in:st={t:.2f}:d=0.35:alpha=1[t{k}]')
            src = f'[t{k}]'
        nxt = f'o{k}'
        parts.append(f'[{cur}]{src}overlay=0:0:shortest=1[{nxt}]')
        cur = nxt
    return parts, cur


def png_inputs(pngs, dur):
    a = []
    for p in pngs:
        a += ['-loop', '1', '-framerate', str(FPS), '-t', f'{dur:.3f}', '-i', str(p)]
    return a


def seg_glass(s, i, tmp, foot, out):
    src = foot / s['src']
    t0, t1, sp = s['t0'], s['t1'], s.get('speed', 1.0)
    dur = (t1 - t0) / sp
    y0 = s.get('y0', 160)
    x = 1040
    def base(d):
        d.rectangle([960, 0, W, H], fill=(6, 9, 8, 170))
        pill(d, x, 70, s.get('pill', REAL_GLASS))
    lines = s.get('lines', [])
    pngs = layers(tmp, f's{i}', base, s.get('kicker'), s.get('head'), lines, x, 0, 800, center_y=560, big=s.get('big', False))
    grade = (OUTDOOR + ',') if s.get('grade') else ''
    pre = f'[0:v]setpts=(PTS-STARTPTS)/{sp},fps={FPS},{grade}split[a][b]'
    bg = '[a]scale=480:-2,crop=480:270,gblur=sigma=9,eq=brightness=-0.22:saturation=0.7,scale=1920:1080[bg]'
    fg = f'[b]crop=720:810:0:{y0},scale=960:1080:flags=lanczos[fg]'
    mix = '[bg][fg]overlay=0:0[v0]'
    chain, last = overlay_chain('v0', pngs, [t for t, _ in lines], 1)
    fin, enc = encode_args(dur)
    graph = ';'.join([pre, bg, fg, mix] + chain + [f'[{last}]{fin}[out]'])
    run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{t0}', '-t', f'{t1 - t0}', '-i', str(src)] + png_inputs(pngs, dur) +
        ['-filter_complex', graph, '-map', '[out]', '-t', f'{dur:.3f}'] + enc + [str(out)])
    return dur


# Panel crops on laptop-1080p.mp4 (1810x1080): w, h, x, y
P_HUD = (442, 224, 1340, 612)
P_CAM = (441, 248, 1340, 107)
P_MAP = (442, 177, 1340, 845)
P_STAT = (444, 145, 1338, 370)


def seg_laptop(s, i, tmp, foot, out):
    src = foot / 'laptop-1080p.mp4'
    t0, t1, sp = s['t0'], s['t1'], s.get('speed', 1.0)
    dur = (t1 - t0) / sp
    # target boxes
    hud = (1180, 598, 60, 150)
    cam = (620, 349, 1270, 150)
    mp = (620, 248, 1270, 529)
    st = (620, 202, 1270, 807)
    def base(d):
        d.rectangle([0, 0, W, H], fill=BG + (0,))
        pill(d, 60, 62, s.get('pill', REAL_LAPTOP))
        for (w, h, x, y), label in ((hud, 'what the glasses show'), (cam, 'webcam: head pose'),
                                    (mp, 'the icons around the screen'), (st, None)):
            d.rounded_rectangle([x - 2, y - 2, x + w + 2, y + h + 2], radius=6, outline=(40, 70, 52, 255), width=2)
            if not label:
                continue
            tw = d.textlength(label, font=F_PILL)
            d.rounded_rectangle([x + 10, y + h - 40, x + 10 + tw + 20, y + h - 8], radius=8, fill=(6, 9, 8, 210))
            d.text((x + 20, y + h - 37), label, font=F_PILL, fill=MUTED + (255,))
    lines = s.get('lines', [])
    pngs = layers(tmp, f's{i}', base, s.get('kicker'), s.get('head'), lines, 60, 772, 1180, small=True)
    pre = f'[0:v]setpts=(PTS-STARTPTS)/{sp},fps={FPS},split=4[a][b][c][e]'
    def crop(lbl, c, t, name):
        return f'[{lbl}]crop={c[0]}:{c[1]}:{c[2]}:{c[3]},scale={t[0]}:{t[1]}:flags=lanczos[{name}]'
    parts = [pre, f'color=c=0x080c0a:s={W}x{H}:r={FPS}:d={dur:.3f}[bg]',
             crop('a', P_HUD, hud, 'p1'), crop('b', P_CAM, cam, 'p2'), crop('c', P_MAP, mp, 'p3'), crop('e', P_STAT, st, 'p4'),
             f'[bg][p1]overlay={hud[2]}:{hud[3]}[q1]', f'[q1][p2]overlay={cam[2]}:{cam[3]}[q2]',
             f'[q2][p3]overlay={mp[2]}:{mp[3]}[q3]', f'[q3][p4]overlay={st[2]}:{st[3]}[v0]']
    chain, last = overlay_chain('v0', pngs, [t for t, _ in lines], 1)
    fin, enc = encode_args(dur)
    graph = ';'.join(parts + chain + [f'[{last}]{fin}[out]'])
    run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{t0}', '-t', f'{t1 - t0}', '-i', str(src)] + png_inputs(pngs, dur) +
        ['-filter_complex', graph, '-map', '[out]', '-t', f'{dur:.3f}'] + enc + [str(out)])
    return dur


def seg_clip(s, i, tmp, clipdirs, out):
    src = next((d / f"{s['clip']}.mp4" for d in clipdirs if (d / f"{s['clip']}.mp4").exists()), None)
    if not src:
        sys.exit(f"clip not found: {s['clip']}")
    t0 = s.get('t0', 0.0)
    full = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(src)],
                                capture_output=True, text=True).stdout)
    t1 = s.get('t1', full)
    dur = t1 - t0
    fin, enc = encode_args(dur)
    run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{t0}', '-t', f'{dur}', '-i', str(src),
         '-vf', f'scale={W}:{H},fps={FPS},{fin}', '-t', f'{dur:.3f}'] + enc + [str(out)])
    return dur


def seg_card(s, i, tmp, out):
    dur = s['dur']
    def base(d):
        if s.get('pill'):
            pill(d, 200, 150, s['pill'], MUTED)
    lines = s.get('lines', [])
    pngs = layers(tmp, f's{i}', base, s.get('kicker'), s.get('head'), lines, 200, 0, 1400, center_y=560)
    parts = [f'color=c=0x080c0a:s={W}x{H}:r={FPS}:d={dur:.3f}[v0]']
    chain, last = overlay_chain('v0', pngs, [t for t, _ in lines], 0)
    fin, enc = encode_args(dur)
    graph = ';'.join(parts + chain + [f'[{last}]{fin}[out]'])
    run(['ffmpeg', '-v', 'error', '-y'] + png_inputs(pngs, dur) +
        ['-filter_complex', graph, '-map', '[out]', '-t', f'{dur:.3f}'] + enc + [str(out)])
    return dur


def build(segs, foot, clipdirs, out, keep=None, only=None):
    tmp = Path(keep) if keep else Path(tempfile.mkdtemp(prefix='halo-cut-'))
    tmp.mkdir(parents=True, exist_ok=True)
    files, total, timeline = [], 0.0, []
    for i, s in enumerate(segs):
        f = tmp / f'seg{i:02d}.mp4'
        if only is None or i in only or not f.exists():
            k = s['kind']
            if k == 'glass':
                d = seg_glass(s, i, tmp, foot, f)
            elif k == 'laptop':
                d = seg_laptop(s, i, tmp, foot, f)
            elif k == 'clip':
                d = seg_clip(s, i, tmp, clipdirs, f)
            else:
                d = seg_card(s, i, tmp, f)
        else:
            d = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(f)],
                                     capture_output=True, text=True).stdout)
        print(f'  {i:2d} {s["kind"]:6s} {d:5.1f} s  {s.get("head") or s.get("clip") or ""}'[:110], flush=True)
        files.append(f); timeline.append({'i': i, 'start': round(total, 3), 'dur': round(d, 3)}); total += d
    lst = tmp / 'concat.txt'
    lst.write_text(''.join(f"file '{f.resolve()}'\n" for f in files))
    run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', str(lst), '-c', 'copy',
         '-movflags', '+faststart', str(out)])
    print(f'{out}: {total:.1f} s')
    # Where each segment starts in the cut, for audio.py.
    Path(out).with_suffix('.json').write_text(json.dumps(timeline, indent=1))
    if not keep:
        shutil.rmtree(tmp)


def main():
    from cuts import VERSIONS
    ap = argparse.ArgumentParser()
    ap.add_argument('--footage', required=True)
    ap.add_argument('--clips', required=True)
    ap.add_argument('--clips2')
    ap.add_argument('--version', required=True, choices=sorted(VERSIONS))
    ap.add_argument('--out', required=True)
    ap.add_argument('--keep', help='keep segment files here (and reuse them)')
    ap.add_argument('--only', help='comma list of segment numbers to re-render (with --keep)')
    a = ap.parse_args()
    clipdirs = [Path(p) for p in (a.clips2, a.clips) if p]
    only = {int(x) for x in a.only.split(',')} if a.only else None
    build(VERSIONS[a.version], Path(a.footage), clipdirs, Path(a.out), a.keep, only)


if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    main()
