#!/usr/bin/env python3
"""
Render the Halo demo video from demo.html (and the 3D room shot from
room3d/index.html in the resume repo, if given).

  python3 scripts/demo-video/render.py --out OUT_DIR [--bg desk.jpg]
      [--room3d path/to/room3d/index.html] [--only 03-event-picks] [--still 03-event-picks:5.0]

Needs: Python playwright, a Chrome or chrome-headless-shell (--chrome or
CHROME_PATH), ffmpeg. Writes one MP4 per shot to OUT_DIR/clips/ and the full
cut to OUT_DIR/halo-demo.mp4 (1920x1080, 30 fps, H.264). The desk photo is
optional (a drawn desk otherwise) and is never part of the repo.
"""
import argparse, base64, functools, http.server, multiprocessing, os, shutil, subprocess, sys, tempfile, threading
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
FPS = 30
# The 3D shots from room3d: (after this shot, id, room3d shot, start s, length s, extra query).
# The room goes after the launch splash ("how it works, in the room"); the Roam walk-in and
# sit-down opens beat 9, starting 1.5 s into its walk, with beat 9's two waiting items.
ROOM3D = [
    ('02b-launch', '02c-room-3d', 'room', 0.0, 15.0, ''),
    ('08-live-agent', '09a-roam-desk-3d', 'roam', 1.5, 11.0, '&rows=beat9'),
]
ROOM_IDS = {r[1]: r for r in ROOM3D}
# Not part of the main cut.
EXTRA = {'xx-make-it-yours', '07p-pair-glasses', '07q-pair-page', '07r-paired', '07k-keys'}


def serve(dirpath):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=str(dirpath))
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def ffmpeg(path, fps=FPS):
    return subprocess.Popen([
        'ffmpeg', '-v', 'error', '-y', '-f', 'image2pipe', '-framerate', str(fps), '-c:v', 'mjpeg', '-i', '-',
        '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
        '-r', str(fps), str(path)], stdin=subprocess.PIPE)


ARGS_2D = ['--disable-gpu']  # Skia on the CPU is several times faster than SwiftShader for 2D
ARGS_3D = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']


def launch(p, chrome, args):
    return p.chromium.launch(executable_path=chrome, args=args) if chrome else p.chromium.launch(args=args)


def open_page(br, url, tag):
    page = br.new_page(viewport={'width': 1920, 'height': 1080})
    page.on('console', lambda m: m.type in ('error', 'warning') and print(f'  {tag}:', m.text))
    page.on('pageerror', lambda e: print(f'  {tag} error:', e))
    page.goto(url)
    page.wait_for_function('() => window.ready', timeout=120000)
    page.evaluate('() => window.ready')
    return page


def shot_list(chrome, base, q):
    with sync_playwright() as p:
        br = launch(p, chrome, ARGS_2D)
        page = open_page(br, f'{base}/demo.html?{q}', 'demo')
        shots = page.evaluate('() => window.SHOTS')
        br.close()
    return [(s['id'], s['dur']) for s in shots]


def grab(page, sid, t, q=0.92):
    if sid in ROOM_IDS:
        _, _, which, t0, _, _ = ROOM_IDS[sid]
        call, t = f'window.renderAt({which!r}, t)', t + t0
    else:
        call = f'window.renderAt({sid!r}, t)'
    data = page.evaluate(f'(t) => {{ {call}; return window.frameJpeg({q}) }}', t)
    return base64.b64decode(data.split(',', 1)[1])


def work(chrome, base, q, room_url, out, jobs):
    with sync_playwright() as p:
        pages = {}
        def page_for(sid):
            kind = sid if sid in ROOM_IDS else 'demo'
            if kind not in pages:
                br = launch(p, chrome, ARGS_3D if kind != 'demo' else ARGS_2D)
                url = room_url + ROOM_IDS[sid][5] if kind != 'demo' else f'{base}/demo.html?{q}'
                pages[kind] = open_page(br, url, kind)
            return pages[kind]
        if jobs and jobs[0][0] == 'still':
            for s in jobs[0][1]:
                sid, t = s.rsplit(':', 1)
                (out / f'still-{sid}-{t}.jpg').write_bytes(grab(page_for(sid), sid, float(t), 0.9))
            return
        for sid, dur in jobs:
            page = page_for(sid)
            n = round(dur * FPS)
            enc = ffmpeg(out / 'clips' / f'{sid}.mp4')
            for i in range(n):
                enc.stdin.write(grab(page, sid, i / FPS))
            enc.stdin.close(); enc.wait()
            print(f'  {sid}: {n} frames', flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--bg')
    ap.add_argument('--icons', default=None, help='icons.json (default: built from src/shared/icons.ts)')
    ap.add_argument('--room3d')
    ap.add_argument('--chrome', default=os.environ.get('CHROME_PATH'))
    ap.add_argument('--only', action='append', default=[])
    ap.add_argument('--still', action='append', default=[], help='shot:t, writes a JPEG instead of video')
    ap.add_argument('--jobs', type=int, default=3)
    ap.add_argument('--join', action='store_true', help='only join the clips already rendered')
    ap.add_argument('--nofilm', action='store_true', help='leave out the "placeholder · film:" tags')
    a = ap.parse_args()

    out = Path(a.out); (out / 'clips').mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix='halo-demo-'))
    shutil.copy(HERE / 'demo.html', stage / 'demo.html')
    shutil.copy(ROOT / 'docs' / 'media' / 'halo-logo-hires.png', stage / 'logo.png')  # the DoraHacks logo
    shutil.copy(ROOT / 'docs' / 'architecture.svg', stage / 'arch.svg')
    icons = Path(a.icons) if a.icons else stage / 'icons.json'
    if not a.icons:
        subprocess.run(['node', str(HERE / 'icons-json.mjs'), str(icons)], check=True)
    else:
        shutil.copy(icons, stage / 'icons.json')
    q = 'icons=icons.json&logo=logo.png&arch=arch.svg'
    if a.nofilm:
        q += '&nofilm=1'
    if a.bg:
        shutil.copy(a.bg, stage / 'desk.jpg'); q += '&bg=desk.jpg'
    if a.room3d:
        # The 3D page loads its three.js and avatar relative to the resume site's static/ folder.
        static = Path(a.room3d).resolve().parents[2]
        (stage / 'static').symlink_to(static)
    srv = serve(stage)
    base = f'http://127.0.0.1:{srv.server_port}'

    shots = shot_list(a.chrome, base, q)
    order = []
    for sid, dur in shots:
        order.append((sid, dur))
        for after, rid, _, _, dur3, _ in ROOM3D:
            if sid == after and a.room3d:
                order.append((rid, dur3))
    room_url = None
    if a.room3d:
        rel = Path(a.room3d).resolve().relative_to(Path(a.room3d).resolve().parents[2])
        room_url = f'{base}/static/{rel.as_posix()}?render=1'
    if a.still:
        jobs = [('still', a.still)]
        work(a.chrome, base, q, room_url, out, jobs)
        return
    todo = [(sid, dur) for sid, dur in order if not a.only or sid in a.only]
    if not a.join:
        # Longest first, spread over the workers.
        buckets = [[] for _ in range(max(1, a.jobs))]
        for i, job in enumerate(sorted(todo, key=lambda j: -j[1])):
            min(buckets, key=lambda b: sum(d for _, d in b)).append(job)
        procs = [multiprocessing.Process(target=work, args=(a.chrome, base, q, room_url, out, b)) for b in buckets if b]
        for pr in procs: pr.start()
        for pr in procs: pr.join()
        if any(pr.exitcode for pr in procs):
            sys.exit('a render worker failed')
    if a.only:
        return
    # The main cut: every shot but the extras, in order.
    lst = out / 'clips' / 'concat.txt'
    lst.write_text(''.join(f"file '{sid}.mp4'\n" for sid, _ in order if sid not in EXTRA))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', str(lst), '-c', 'copy',
                    '-movflags', '+faststart', str(out / 'halo-demo.mp4')], check=True)
    total = sum(d for sid, d in order if sid not in EXTRA)
    print(f'halo-demo.mp4: {total:.1f} s')


if __name__ == '__main__':
    sys.exit(main())
