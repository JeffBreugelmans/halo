import { describe, expect, it } from 'vitest'
import { NOD_DEFAULTS, NOD_MEASURE, NodDetector, nodConfig, tuneFromNod, type NodConfig } from './nod'

/** Seeded noise, so a failure is repeatable. */
function rng(seed: number) {
  let a = seed >>> 0
  const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  return (sd: number) => sd * Math.sqrt(-2 * Math.log(u() || 1e-9)) * Math.cos(2 * Math.PI * u())
}

/** A dip of `amp` degrees lasting `ms`, starting at `at` (raised cosine: down and back). */
const dip = (t: number, at: number, ms: number, amp: number) =>
  t < at || t > at + ms ? 0 : (amp * (1 - Math.cos((2 * Math.PI * (t - at)) / ms))) / 2

/** Feed `down(t)` (and `cross(t)`) at 30 fps for `ms`; returns every nod's start time. */
function run(down: (t: number) => number, ms: number, cfg: NodConfig = NOD_DEFAULTS, cross: (t: number) => number = () => 0, noise = 0, seed = 1) {
  const n = rng(seed)
  const d = new NodDetector(cfg)
  const out: { t: number; depth: number; ms: number; vel: number }[] = []
  for (let t = 0; t <= ms; t += 33) {
    const r = d.push(t, down(t) + n(noise), cross(t) + n(noise))
    if (r) out.push({ t, ...r })
  }
  return out
}

describe('nod shape', () => {
  it('a small natural nod counts (4°, under half a second)', () => {
    const got = run(t => dip(t, 500, 420, 4), 2000)
    expect(got).toHaveLength(1)
    expect(got[0].depth).toBeGreaterThan(3)
    expect(got[0].depth).toBeLessThan(4.5)
  })

  it('a small nod still counts through tracking jitter', () => {
    for (const seed of [1, 2, 3, 4, 5]) expect(run(t => dip(t, 500, 420, 4.5), 2000, NOD_DEFAULTS, () => 0, 0.4, seed), `seed ${seed}`).toHaveLength(1)
  })

  it('a big exaggerated nod counts too', () => {
    expect(run(t => dip(t, 300, 600, 14), 1500)).toHaveLength(1)
  })

  it('looking down at the keyboard and staying there is not a nod', () => {
    // Down 15° in 300 ms, then held.
    expect(run(t => (t < 300 ? 0 : 15 * Math.min(1, (t - 300) / 300)), 3000)).toHaveLength(0)
  })

  it('a look down and back that is too slow is not a nod', () => {
    expect(run(t => dip(t, 300, 1600, 10), 2500)).toHaveLength(0)
  })

  it('a quick look down at the keyboard and back (deep) is not a nod', () => {
    expect(run(t => dip(t, 300, 650, 30), 1500)).toHaveLength(0)
  })

  it('slow drift in posture is not a nod', () => {
    expect(run(t => 6 * Math.min(1, t / 3000) + 2 * Math.sin(t / 900), 6000)).toHaveLength(0)
  })

  it('tracking noise alone is never a nod', () => {
    for (const seed of [11, 12, 13]) expect(run(() => 0, 30_000, NOD_DEFAULTS, () => 0, 0.8, seed), `seed ${seed}`).toHaveLength(0)
  })

  it('a single-frame tracking spike is not a nod', () => {
    expect(run(t => (t === 495 ? 8 : 0), 1500)).toHaveLength(0)
  })

  it('a diagonal look toward an icon (yaw moving too) is not a nod', () => {
    expect(run(t => dip(t, 300, 450, 5), 1500, NOD_DEFAULTS, t => (t < 300 ? 0 : Math.min(12, (t - 300) / 30)))).toHaveLength(0)
  })

  it('two nods in a row: the second waits out the cooldown', () => {
    const got = run(t => dip(t, 300, 400, 5) + dip(t, 900, 400, 5) + dip(t, 2400, 400, 5), 3500)
    expect(got.map(g => g.t > 2400)).toEqual([false, true])
  })

  it('upward first (chin up) is not a nod', () => {
    expect(run(t => -dip(t, 300, 400, 6), 1500)).toHaveLength(0)
  })
})

describe('nod tuning from setup', () => {
  it('measures his nod with the loose settings', () => {
    const got = run(t => dip(t, 400, 380, 2.4), 1500, NOD_MEASURE)
    expect(got).toHaveLength(1)
    expect(got[0].ms).toBeGreaterThan(150)
    expect(got[0].ms).toBeLessThan(500)
  })

  it('sets thresholds from it, so a nod smaller than his default counts', () => {
    const [m] = run(t => dip(t, 400, 380, 2.6), 1500, NOD_MEASURE)
    const tune = tuneFromNod(m)
    expect(tune.minDeg).toBeLessThan(NOD_DEFAULTS.minDeg)
    expect(run(t => dip(t, 400, 380, 2.4), 1500)).toHaveLength(0) // too small for the defaults
    expect(run(t => dip(t, 400, 380, 2.4), 1500, nodConfig(tune))).toHaveLength(1)
    // Still no nod from a held look down, or from noise.
    expect(run(t => (t < 300 ? 0 : 15 * Math.min(1, (t - 300) / 300)), 3000, nodConfig(tune))).toHaveLength(0)
    expect(run(() => 0, 20_000, nodConfig(tune), () => 0, 0.6, 21)).toHaveLength(0)
  })

  it('keeps the thresholds in a sane range whatever was measured', () => {
    const tiny = tuneFromNod({ depth: 0.5, ms: 100, vel: 2 })
    const huge = tuneFromNod({ depth: 40, ms: 2000, vel: 400 })
    expect(tiny).toMatchObject({ minDeg: 1.5, maxDeg: 15, minVel: 8, maxMs: 450 })
    expect(huge).toMatchObject({ minDeg: 6, maxDeg: 40, minVel: 40, maxMs: 1000 })
    expect(nodConfig(null)).toBe(NOD_DEFAULTS)
  })
})
