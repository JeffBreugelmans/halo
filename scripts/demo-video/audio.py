#!/usr/bin/env python3
"""
Sound for a cut made by cut.py: the narration, Jeff's own voice from the footage, and a music bed.

  python3 audio.py --version A --video A.mp4 --footage DIR --music bed.wav --out A-sound.mp4
      (--voice af_heart --kokoro DIR | --takes DIR) [--script read-aloud.md]

The video's segment timeline comes from cut.py (A.json next to A.mp4). Each segment in cuts.py may
carry "vo" (seconds into the segment, line) and "live" (source seconds in its footage, kept as is).
Narration is either text to speech with Kokoro (kokoro-onnx, runs offline; --kokoro holds
kokoro-v1.0.onnx and voices-v1.0.bin) or Jeff's own takes: --takes DIR with one file per line,
01.wav, 02.wav, ... in script order (any format ffmpeg reads; leading and trailing silence is trimmed).
--script writes the read-aloud script with each line's time and how long it may run.
Music is ducked under every voice; the mix is normalised to -15 LUFS.
"""
import argparse, json, subprocess, sys, tempfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
SR = 48000


def decode(args):
    pcm = subprocess.run(['ffmpeg', '-v', 'error'] + args + ['-vn', '-ac', '1', '-ar', str(SR), '-f', 's16le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(pcm, np.int16).astype(np.float32) / 32768


def trim(x, thr=0.01, pre=0.02, post=0.08):
    nz = np.nonzero(np.abs(x) > thr)[0]
    if not len(nz):
        return x[:0]
    return x[max(0, nz[0] - int(pre * SR)):nz[-1] + int(post * SR)]


def fade(x, d=0.08):
    n = min(int(d * SR), len(x) // 2)
    if n:
        x = x.copy(); x[:n] *= np.linspace(0, 1, n); x[-n:] *= np.linspace(1, 0, n)
    return x


def rms_db(x):
    loud = x[np.abs(x) > 0.02]
    return 20 * np.log10(np.sqrt((loud ** 2).mean()) + 1e-9) if len(loud) else -90


def events(segs, timeline):
    """Narration lines and live clips with their times in the cut."""
    vo, live = [], []
    for s, t in zip(segs, timeline):
        for off, text in s.get('vo', []):
            vo.append({'at': t['start'] + off, 'text': text, 'seg': t['i']})
        for a, b in s.get('live', []):
            at = t['start'] + (a - s['t0']) / s.get('speed', 1.0)
            live.append({'at': at, 'end': at + (b - a), 'src': s['src'], 'a': a, 'b': b})
    return vo, live


def room(vo, live, total):
    """How long each narration line may run: up to the next line or live clip, less a breath."""
    starts = sorted([v['at'] for v in vo] + [l['at'] for l in live] + [total])
    for v in vo:
        nxt = min(t for t in starts if t > v['at'] + 1e-6)
        v['max'] = round(nxt - v['at'] - 0.25, 2)


def write_script(vo, live, path):
    rows = sorted([('vo', v) for v in vo] + [('live', l) for l in live], key=lambda r: r[1]['at'])
    out = ['# Voiceover for cut A, to read aloud', '',
           'One line per take, in order: 01, 02, ... Save each as its own file (or record them all in one file',
           'with two seconds of silence between lines, and I split it). Read at an easy pace; each line has',
           'room to spare. Lines marked "live" are already your voice from the footage: skip them.',
           'Say "I" and "my" instead of "you" and "your" if that feels more natural; the timing stays the same.', '',
           '| # | Starts at | Up to | Line |', '| --- | --- | --- | --- |']
    n = 0
    for kind, r in rows:
        t = f"{int(r['at'] // 60)}:{r['at'] % 60:04.1f}"
        if kind == 'vo':
            n += 1
            text = r['text'].replace('G two', 'G2').replace('D G X', 'DGX')
            out.append(f"| {n:02d} | {t} | {r['max']:.1f} s | {text} |")
        else:
            out.append(f"| live | {t} | {r['end'] - r['at']:.1f} s | (your voice from the footage) |")
    Path(path).write_text('\n'.join(out) + '\n')


def narration_tts(vo, kokoro_dir, voice):
    from kokoro_onnx import Kokoro
    from scipy.signal import resample_poly
    k = Kokoro(str(Path(kokoro_dir) / 'kokoro-v1.0.onnx'), str(Path(kokoro_dir) / 'voices-v1.0.bin'))
    lang = 'en-gb' if voice[0] == 'b' else 'en-us'
    takes = []
    for v in vo:
        speed = 1.0
        while True:
            s, sr = k.create(v['text'], voice=voice, speed=speed, lang=lang)
            s = trim(resample_poly(s, SR, sr).astype(np.float32))
            if len(s) / SR <= v['max'] or speed >= 1.15:
                break
            speed = round(speed + 0.05, 2)
        takes.append(s)
    return takes


def narration_takes(vo, takes_dir):
    files = sorted(p for p in Path(takes_dir).iterdir() if p.suffix.lower() in ('.wav', '.m4a', '.mp3', '.aac', '.flac', '.ogg'))
    if len(files) == 1 and len(vo) > 1:
        # One long recording: split on pauses of 1.2 s or more.
        x = decode(['-i', str(files[0])])
        w = int(0.05 * SR); loud = np.array([np.sqrt((x[i:i + w] ** 2).mean()) for i in range(0, len(x) - w, w)])
        on = loud > max(0.01, np.percentile(loud, 90) * 0.12)
        parts, start, quiet = [], None, 0
        for i, o in enumerate(on):
            if o:
                start = i if start is None else start; quiet = 0
            elif start is not None:
                quiet += 1
                if quiet * 0.05 >= 1.2:
                    parts.append(x[start * w:(i - quiet + 3) * w]); start, quiet = None, 0
        if start is not None:
            parts.append(x[start * w:])
        parts = [trim(p) for p in parts if len(p) > 0.4 * SR]
        if len(parts) != len(vo):
            sys.exit(f'found {len(parts)} lines in {files[0].name}, expected {len(vo)}')
        return parts
    if len(files) != len(vo):
        sys.exit(f'{len(files)} takes in {takes_dir}, expected {len(vo)}')
    return [trim(decode(['-i', str(f)])) for f in files]


def main():
    from cuts import VERSIONS
    ap = argparse.ArgumentParser()
    ap.add_argument('--version', required=True, choices=sorted(VERSIONS))
    ap.add_argument('--video', required=True)
    ap.add_argument('--footage', required=True)
    ap.add_argument('--music')
    ap.add_argument('--music-db', type=float, default=-14.0)
    ap.add_argument('--voice', default='af_heart')
    ap.add_argument('--kokoro')
    ap.add_argument('--takes')
    ap.add_argument('--no-vo', action='store_true', help='only Jeff\'s live lines and the music')
    ap.add_argument('--script')
    ap.add_argument('--out')
    a = ap.parse_args()

    segs = VERSIONS[a.version]
    timeline = json.loads(Path(a.video).with_suffix('.json').read_text())
    total = timeline[-1]['start'] + timeline[-1]['dur']
    vo, live = events(segs, timeline)
    room(vo, live, total)
    if a.script:
        write_script(vo, live, a.script)
        print('script:', a.script)
    if not a.out:
        return

    if a.no_vo:
        vo, takes = [], []
    else:
        takes = narration_takes(vo, a.takes) if a.takes else narration_tts(vo, a.kokoro, a.voice)
    voice = np.zeros(int((total + 2) * SR), np.float32)
    level = np.median([rms_db(t) for t in takes]) if takes else -20.0
    for v, t in zip(vo, takes):
        flag = '  LONG' if len(t) / SR > v['max'] + 0.25 else ''
        print(f"{v['at']:7.2f}  {len(t) / SR:5.2f}/{v['max']:5.2f} s{flag}  {v['text'][:60]}")
        t = fade(t * 10 ** ((level - rms_db(t)) / 20), 0.02)
        i = int(v['at'] * SR); voice[i:i + len(t)] += t[:len(voice) - i]
    for l in live:
        x = decode(['-ss', f"{l['a']}", '-t', f"{l['b'] - l['a']}", '-i', str(Path(a.footage) / l['src']),
                    '-af', 'highpass=f=90,afftdn=nf=-28,acompressor=threshold=-24dB:ratio=3:attack=5:release=150'])
        x = fade(x * 10 ** ((level - rms_db(x)) / 20), 0.08)
        print(f"{l['at']:7.2f}  live {l['src']} {l['a']}-{l['b']}")
        i = int(l['at'] * SR); voice[i:i + len(x)] += x[:len(voice) - i]
    voice = voice[:int(total * SR)]
    voice *= 0.5 / max(1e-6, np.abs(voice).max())

    tmp = Path(tempfile.mkdtemp(prefix='halo-audio-'))
    (tmp / 'voice.raw').write_bytes((voice * 32767).astype(np.int16).tobytes())
    ins = ['-i', a.video, '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', str(tmp / 'voice.raw')]
    vf = '[1:a]aformat=channel_layouts=stereo,asplit=2[vo][key]'
    if a.music:
        ins += ['-i', a.music]
        graph = (f'{vf};[2:a]aresample={SR},aformat=channel_layouts=stereo,volume={a.music_db}dB[mu];'
                 '[mu][key]sidechaincompress=threshold=0.015:ratio=6:attack=40:release=600[duck];'
                 '[vo][duck]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-15:TP=-1.5:LRA=11[a]')
    else:
        graph = '[1:a]aformat=channel_layouts=stereo,loudnorm=I=-15:TP=-1.5:LRA=11[a]'
    subprocess.run(['ffmpeg', '-v', 'error', '-y'] + ins + ['-filter_complex', graph, '-map', '0:v', '-map', '[a]',
                    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', f'{total:.3f}', '-movflags', '+faststart', a.out],
                   check=True)
    print(f'{a.out}: {total:.1f} s')


if __name__ == '__main__':
    sys.path.insert(0, str(HERE))
    main()
