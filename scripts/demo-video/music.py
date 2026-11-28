"""Three short music beds, synthesised from scratch (no samples, no borrowed melodies)."""
import numpy as np, soundfile as sf, sys
from scipy.signal import butter, sosfilt, fftconvolve
SR = 44100
rng = np.random.default_rng(7)

def mtof(m): return 440.0 * 2 ** ((m - 69) / 12)
def t_(d): return np.arange(int(d * SR)) / SR

def lp(x, fc, order=2): return sosfilt(butter(order, fc, 'low', fs=SR, output='sos'), x)
def hp(x, fc, order=2): return sosfilt(butter(order, fc, 'high', fs=SR, output='sos'), x)

def saw(f, d, harm=14, detune=0.0):
    t = t_(d); y = np.zeros_like(t)
    ph = rng.uniform(0, 2*np.pi)
    for n in range(1, harm + 1):
        if f * n > 9000: break
        y += np.sin(2*np.pi*f*(1+detune)*n*t + ph*n) / n
    return y

def env(n, a, r, sus=1.0):
    e = np.ones(n) * sus
    na, nr = int(a*SR), int(r*SR)
    e[:na] = np.linspace(0, sus, na) ** 2 if na else e[:na]
    if nr: e[-nr:] *= np.linspace(1, 0, nr) ** 2
    return e

def reverb(x, secs=2.8, mix=0.35, damp=5000):
    n = int(secs * SR); tt = np.arange(n) / SR
    out = []
    for ch in range(2):
        ir = rng.standard_normal(n) * np.exp(-tt * 6.9 / secs)
        ir = lp(ir, damp); ir[:int(0.012*SR)] = 0; ir /= np.sqrt((ir**2).sum())
        out.append(fftconvolve(x[ch], ir)[:x.shape[1]])
    wet = np.array(out); wet *= np.sqrt((x**2).mean() / max((wet**2).mean(), 1e-12))
    return (1 - mix) * x + mix * wet

def place(buf, sig, start, pan=0.0):
    i = int(start * SR); j = min(buf.shape[1], i + len(sig)); sig = sig[:j-i]
    buf[0, i:j] += sig * np.sqrt(0.5 * (1 - pan)); buf[1, i:j] += sig * np.sqrt(0.5 * (1 + pan))

def pad_chord(buf, notes, start, d, gain=0.05, cutoff=1800):
    for k, m in enumerate(notes):
        f = mtof(m)
        for det, pan in ((-0.004, -0.6), (0.0, 0.0), (0.0045, 0.6)):
            v = lp(saw(f, d + 1.5, detune=det), cutoff, 4) * env(int((d + 1.5)*SR), 1.2, 2.0) * gain
            place(buf, v, start, pan * (0.4 + 0.15*k))

def pluck(f, d=1.2):
    t = t_(d); e = np.exp(-t * 5.5) * (1 - np.exp(-t * 400))
    return (np.sin(2*np.pi*f*t) + 0.3*np.sin(4*np.pi*f*t) + 0.08*np.sin(6*np.pi*f*t)) * e

def ep(f, d=2.0, vel=1.0):
    t = t_(d); idx = 1.4 * vel * np.exp(-t * 3)
    y = np.sin(2*np.pi*f*t + idx*np.sin(2*np.pi*f*t)) * np.exp(-t * 1.6)
    y += 0.12 * vel * np.sin(2*np.pi*f*14*t) * np.exp(-t * 30)
    return y * (1 - np.exp(-t * 300))

def kick(d=0.45):
    t = t_(d); f = 45 + 75*np.exp(-t*30)
    return np.sin(2*np.pi*np.cumsum(f)/SR) * np.exp(-t*7)

def hat(d=0.06):
    return hp(rng.standard_normal(int(d*SR)), 7000) * np.exp(-t_(d)*70)

def delay(x, secs, fb=0.35, mix=0.3):
    n = int(secs*SR); y = x.copy()
    tap = x.copy()
    for k in range(1, 5):
        tap = np.concatenate([np.zeros((2, n)), tap[:, :-n]], axis=1) * fb
        tap = tap[::-1] if k % 2 else tap   # ping-pong
        y += tap * mix / fb
    return y

def master(buf, d, target=0.1):
    buf = buf[:, :int(d*SR)]
    buf *= target / np.sqrt((buf**2).mean())
    buf = np.tanh(buf * 1.6) / 1.6
    fi, fo = int(1.5*SR), int(3.0*SR)
    buf[:, :fi] *= np.linspace(0, 1, fi); buf[:, -fo:] *= np.linspace(1, 0, fo)
    return buf / max(1.0, np.abs(buf).max() / 0.89)

D = float(sys.argv[1]) if len(sys.argv) > 1 else 24.0
WHICH = sys.argv[2:] or ['glass', 'pulse', 'lofi']
# Progression in D: Dmaj9, Bm9, Gmaj9, A6sus2. Voicings are plain stacked chord tones.
PROG = [[50, 57, 61, 64, 66], [47, 54, 57, 61, 62], [43, 50, 54, 57, 62], [45, 52, 54, 59, 64]]

def bed_glass():
    buf = np.zeros((2, int((D+4)*SR)))
    for i in range(int(D // 4) + 1):
        pad_chord(buf, PROG[i % 4], i*4.0, 4.0, 0.045, 1500 + 300*(i % 2))
        place(buf, lp(saw(mtof(PROG[i % 4][0]-12), 5.5, 6), 300) * env(int(5.5*SR), 0.8, 2) * 0.12, i*4.0)
    bells = [(2.0, 78), (5.5, 81), (9.8, 76), (13.5, 78), (17.6, 74), (21.0, 76)]
    for s, m in bells:
        place(buf, pluck(mtof(m), 3.0) * 0.06, s, rng.uniform(-0.5, 0.5))
    return master(reverb(buf, 3.5, 0.5), D)

def bed_pulse():
    bpm = 96; e8 = 60 / bpm / 2
    buf = np.zeros((2, int((D+4)*SR))); arp = np.zeros_like(buf)
    bar = 4 * 60 / bpm
    i = 0; t = 0.0
    while t < D:
        ch = PROG[i % 4]
        pad_chord(buf, ch, t, bar, 0.028, 1200)
        bass = lp(saw(mtof(ch[0]-12), bar, 5), 220) * env(int(bar*SR), 0.02, 0.2) * 0.22
        place(buf, bass, t)
        pattern = [ch[1]+12, ch[2]+12, ch[3]+12, ch[4]+12, ch[3]+12, ch[2]+12, ch[4]+12, ch[3]+24-12]
        for k, m in enumerate(pattern):
            place(arp, pluck(mtof(m), 0.9) * (0.09 if k % 2 == 0 else 0.065), t + k*e8, 0.0)
        t += bar; i += 1
    buf += delay(arp, e8*1.5, 0.4, 0.35)
    # soft pump: duck everything a little on each beat
    n = buf.shape[1]; beat = int(60/bpm*SR); pump = np.ones(n)
    for s in range(0, n, beat):
        k = min(beat, n - s); pump[s:s+k] = 1 - 0.18*np.exp(-np.arange(k)/SR*9)
    return master(reverb(buf * pump, 2.4, 0.3), D)

def bed_lofi():
    bpm = 84; beat = 60/bpm; bar = 4*beat
    prog = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60, 64], [48, 52, 55, 59]]  # Fmaj7 Em7 Dm9 Cmaj7
    buf = np.zeros((2, int((D+4)*SR))); drums = np.zeros_like(buf)
    i = 0; t = 0.0
    while t < D:
        ch = prog[i % 4]
        for k, m in enumerate(ch):   # gently strummed
            place(buf, ep(mtof(m), bar + 0.5, 0.8) * 0.07, t + 0.018*k + rng.uniform(0, 0.01), -0.3 + 0.15*k)
        place(buf, ep(mtof(ch[1]), beat*1.5, 0.6) * 0.04, t + 2.5*beat, 0.3)
        place(buf, lp(np.sin(2*np.pi*mtof(ch[0]-24)*t_(bar)), 200) * env(int(bar*SR), 0.01, 0.3) * 0.2, t)
        for b in range(4):
            if b in (0, 2) or (b == 3 and i % 2): place(drums, kick() * 0.35, t + b*beat + (beat/2 if b == 3 else 0))
            for h in range(2):
                place(drums, hat() * (0.05 if h == 0 else 0.03), t + b*beat + h*beat/2 + (0.025 if h else 0), 0.2)
            if b in (1, 3): place(drums, lp(hp(rng.standard_normal(int(0.18*SR)), 900), 4000) * np.exp(-t_(0.18)*22) * 0.06, t + b*beat)
        t += bar; i += 1
    out = reverb(buf, 2.0, 0.28) + lp(drums, 9000)
    return master(lp(out, 7500), D)

for name, fn in (('glass', bed_glass), ('pulse', bed_pulse), ('lofi', bed_lofi)):
    if name not in WHICH: continue
    sf.write(f'music-{name}-{int(D)}.wav', fn().T, SR); print(name)
