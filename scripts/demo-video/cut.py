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
REAL_GLASS = 'Through the lens'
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


# demo recording 2 (laptop2-1080p.mp4, 1810x1080): the page from the HUD preview to the icon map, w, h, x, y.
P_PAGE = (1716, 775, 40, 225)
PAGE_W, PAGE_X, PAGE_Y = 1800, 60, 34


def push_in(src, t0, dur, page_src, page_dst, zoom, out):
    """A slow push-in from the whole page to one panel (zoom = dict(box=(x, y, w, h) in the capture,
    scale, a, b): the panel ends at `scale` times its size, centred over the page area, from a to b s)."""
    import numpy as np
    bx, by, bw, bh = zoom['box']; k1 = zoom.get('scale', 2.0); a, b = zoom.get('a', 0.3), zoom.get('b', 2.0)
    sx, sy, sw, sh = page_src; dx, dy, dw, dh = page_dst
    k0 = dw / sw
    ew, eh = bw * k1, bh * k1
    end = (W / 2 - ew / 2, dy + dh / 2 - eh / 2, ew, eh)
    c0s, c1s = (sx + sw / 2, sy + sh / 2), (bx + bw / 2, by + bh / 2)
    c0d, c1d = (dx + dw / 2, dy + dh / 2), (end[0] + ew / 2, end[1] + eh / 2)
    probe = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                            '-of', 'csv=p=0', str(src)], capture_output=True, text=True).stdout.split(',')
    iw, ih = int(probe[0]), int(probe[1])
    dec = subprocess.Popen(['ffmpeg', '-v', 'error', '-ss', f'{t0}', '-t', f'{dur}', '-i', str(src), '-vf', f'fps={FPS}',
                            '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
    enc = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}',
                            '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '14',
                            '-pix_fmt', 'yuv420p', str(out)], stdin=subprocess.PIPE)
    n = 0
    while True:
        raw = dec.stdout.read(iw * ih * 3)
        if len(raw) < iw * ih * 3:
            break
        t = n / FPS; n += 1
        p = min(1.0, max(0.0, (t - a) / (b - a))); p = p * p * (3 - 2 * p)
        k = k0 * (k1 / k0) ** p
        rw, rh = dw + (ew - dw) * p, dh + (eh - dh) * p
        cs = (c0s[0] + (c1s[0] - c0s[0]) * p, c0s[1] + (c1s[1] - c0s[1]) * p)
        cd = (c0d[0] + (c1d[0] - c0d[0]) * p, c0d[1] + (c1d[1] - c0d[1]) * p)
        box = (cs[0] - rw / k / 2, cs[1] - rh / k / 2, cs[0] + rw / k / 2, cs[1] + rh / k / 2)
        im = Image.frombytes('RGB', (iw, ih), raw).resize((round(rw), round(rh)), Image.LANCZOS, box=box)
        fr = Image.new('RGB', (W, H), (8, 12, 10))
        X, Y = round(cd[0] - rw / 2), round(cd[1] - rh / 2)
        fr.paste(im, (X, Y))
        ImageDraw.Draw(fr).rounded_rectangle([X - 2, Y - 2, X + round(rw) + 2, Y + round(rh) + 2], radius=8,
                                             outline=(40, 70, 52), width=2)
        enc.stdin.write(fr.tobytes())
    enc.stdin.close(); enc.wait(); dec.wait()
    return out


def seg_page(s, i, tmp, foot, out):
    """The tracker page as Jeff recorded it (his own voice), big, section title underneath,
    optional boxes that light up the panel he talks about: hl=[(a, b, (x, y, w, h), label)]."""
    src = foot / s['src']
    t0, t1 = s['t0'], s['t1']
    dur = t1 - t0
    cw, ch, cx, cy = P_PAGE
    k = PAGE_W / cw
    th = round(ch * k / 2) * 2
    zoom = s.get('zoom')
    def base(d):
        if zoom:
            return  # the push-in video draws its own frame
        d.rounded_rectangle([PAGE_X - 2, PAGE_Y - 2, PAGE_X + PAGE_W + 2, PAGE_Y + th + 2], radius=8,
                            outline=(40, 70, 52, 255), width=2)
    lines = s.get('lines', [])
    pngs = layers(tmp, f's{i}', base, s.get('kicker'), s.get('head'), lines, PAGE_X, PAGE_Y + th + 26, 1760, small=True)
    hls = []
    for n, (a, b, (x, y, w, h), label) in enumerate(s.get('hl', [])):
        im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        X, Y = PAGE_X + (x - cx) * k, PAGE_Y + (y - cy) * k
        d.rounded_rectangle([X - 6, Y - 6, X + w * k + 6, Y + h * k + 6], radius=12, outline=GREEN + (255,), width=5)
        if label:
            tw = d.textlength(label, font=F_PILL)
            ly = Y - 56 if Y - 56 > 0 else Y + 12
            d.rounded_rectangle([X - 6, ly, X + tw + 30, ly + 44], radius=10, fill=(6, 9, 8, 235), outline=GREEN + (255,), width=2)
            d.text((X + 12, ly + 9), label, font=F_PILL, fill=GREEN + (255,))
        f = tmp / f's{i}-hl{n}.png'; im.save(f); hls.append((f, a, b))
    if zoom:
        src = push_in(src, t0, dur, (cx, cy, cw, ch), (PAGE_X, PAGE_Y, PAGE_W, th), zoom, tmp / f's{i}-zoom.mp4')
        t0 = 0.0
        parts = [f'[0:v]setpts=PTS-STARTPTS,fps={FPS}[v0]']
    else:
        pre = f'[0:v]setpts=PTS-STARTPTS,fps={FPS},crop={cw}:{ch}:{cx}:{cy},scale={PAGE_W}:{th}:flags=lanczos[pg]'
        parts = [pre, f'color=c=0x080c0a:s={W}x{H}:r={FPS}:d={dur:.3f}[bg]', f'[bg][pg]overlay={PAGE_X}:{PAGE_Y}[v0]']
    chain, last = overlay_chain('v0', pngs, [t for t, _ in lines], 1)
    parts += chain
    first = 1 + len(pngs)
    for n, (f, a, b) in enumerate(hls):
        parts.append(f'[{first + n}:v]format=rgba,fade=in:st={a:.2f}:d=0.3:alpha=1,fade=out:st={b - 0.3:.2f}:d=0.3:alpha=1[h{n}]')
        parts.append(f'[{last}][h{n}]overlay=0:0:shortest=1[hh{n}]'); last = f'hh{n}'
    fin, enc = encode_args(dur)
    graph = ';'.join(parts + [f'[{last}]{fin}[out]'])
    run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{t0}', '-t', f'{dur}', '-i', str(src)] +
        png_inputs(pngs + [f for f, _, _ in hls], dur) +
        ['-filter_complex', graph, '-map', '[out]', '-t', f'{dur:.3f}'] + enc + [str(out)])
    return dur


PAIR_PAGES = None  # set by --pair-pages: pair_page.py's output (its list.txt)


def seg_pair(s, i, tmp, foot, out):
    """Pairing: the code on the real HUD (a still from the pairing take) beside the real Halo page
    with that code typed in (pair_page.py)."""
    if not PAIR_PAGES:
        sys.exit('the pairing shot needs --pair-pages (pair_page.py output)')
    dur = s['dur']
    still = tmp / f's{i}-pov.png'
    run(['ffmpeg', '-v', 'error', '-y', '-ss', f"{s['still_t']}", '-i', str(foot / s['src']), '-frames:v', '1', str(still)])
    lx, ly, lw, lh = 50, 214, 880, 624     # the HUD still (crop 720x510 of the 720x1280 take)
    rx, ry, rw, rh = 970, 238, 900, 576    # the page (crop 1000x640 of the 1200x950 screenshots)
    def base(d):
        pill(d, lx, ly - 70, REAL_GLASS)
        pill(d, rx, ly - 70, 'On the laptop: the Halo page', MUTED)
        d.rounded_rectangle([rx - 2, ry - 2, rx + rw + 2, ry + rh + 2], radius=8, outline=(40, 70, 52, 255), width=2)
    lines = s.get('lines', [])
    pngs = layers(tmp, f's{i}', base, s.get('kicker'), s.get('head'), lines, lx, 880, 1800, small=True)
    parts = [f'color=c=0x080c0a:s={W}x{H}:r={FPS}:d={dur:.3f}[bg]',
             f'[0:v]crop=720:510:0:{s.get("y0", 165)},scale={lw}:{lh}:flags=lanczos[l]',
             f'[1:v]fps={FPS},crop=1000:640:200:160,scale={rw}:{rh}:flags=lanczos,setpts=PTS-STARTPTS[r]',
             f'[bg][l]overlay={lx}:{ly}[a]', f'[a][r]overlay={rx}:{ry}:eof_action=repeat[v0]']
    chain, last = overlay_chain('v0', pngs, [t for t, _ in lines], 2)
    fin, enc = encode_args(dur)
    graph = ';'.join(parts + chain + [f'[{last}]{fin}[out]'])
    run(['ffmpeg', '-v', 'error', '-y', '-loop', '1', '-framerate', str(FPS), '-t', f'{dur:.3f}', '-i', str(still),
         '-f', 'concat', '-safe', '0', '-i', str(PAIR_PAGES)] + png_inputs(pngs, dur) +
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
            elif k == 'page':
                d = seg_page(s, i, tmp, foot, f)
            elif k == 'pair':
                d = seg_pair(s, i, tmp, foot, f)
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
    ap.add_argument('--pair-pages', help="pair_page.py's list.txt, for the pairing shot")
    a = ap.parse_args()
    global PAIR_PAGES
    PAIR_PAGES = a.pair_pages
    clipdirs = [Path(p) for p in (a.clips2, a.clips) if p]
    only = {int(x) for x in a.only.split(',')} if a.only else None
    build(VERSIONS[a.version], Path(a.footage), clipdirs, Path(a.out), a.keep, only)


if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    main()
