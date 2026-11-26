/**
 * A nod, told by its shape rather than by how far the head goes.
 *
 * A nod is a quick dip and a return: the chin goes down, fast, and comes most
 * of the way back up within about half a second. Looking down at the keyboard
 * also goes down, but it stays there; settling into a new posture goes down
 * slowly; tracking jitter goes nowhere in particular. So instead of one big
 * threshold (the old 7°, which made Jeff exaggerate), a nod needs:
 *
 *   depth  at least minDeg below a short rolling rest value (small: 3° by
 *          default, or half of his own nod from setup), and at most maxDeg
 *          (a full look down and back is not a nod);
 *   speed  a peak downward speed of at least minVel °/s, so slow drift and a
 *          slow look never start one;
 *   return back up by returnFrac of the depth within maxMs of starting, so a
 *          held look down is never a nod;
 *   still  the other axis (yaw for the webcam) moving less than crossDeg or
 *          crossRatio × depth, so a diagonal look toward an icon is not a nod.
 *
 * The signal is cleaned first: a median of 3 drops single-frame tracking
 * spikes, then a short exponential smooth (smoothMs). Feed it the RAW pose,
 * not the One Euro-filtered one: that filter is tuned for a steady HUD and
 * flattens a quick small nod, which is a big part of why nods had to be big.
 *
 * Axis-agnostic and pure: `down` is any angle that grows when the chin goes
 * down (the webcam's −pitch, or the IMU's pitch with its downSign), so the
 * glasses-only detector can use the same shape test once a probe recording
 * gives its real thresholds.
 */

export interface NodConfig {
  /** Shallowest dip that counts, degrees. */
  minDeg: number
  /** Deepest: beyond this it was a look down and back, not a nod. */
  maxDeg: number
  /** Peak downward speed it needs, °/s. */
  minVel: number
  /** Down and back within this long from the start of the dip. */
  maxMs: number
  /** Shorter than this is a bump. */
  minMs: number
  /** How far back up (fraction of the depth) ends the nod. */
  returnFrac: number
  /** The cross axis may move this much, or crossRatio × depth, whichever is more. */
  crossDeg: number
  crossRatio: number
  /** Rest value time constant: how fast it follows posture between nods. */
  restMs: number
  /** Smoothing time constant for the cleaned signal. */
  smoothMs: number
  /** Nothing fires for this long after a nod (its rebound). */
  cooldownMs: number
}

export const NOD_DEFAULTS: NodConfig = {
  minDeg: 3,
  maxDeg: 25,
  minVel: 20,
  maxMs: 700,
  minMs: 120,
  returnFrac: 0.6,
  crossDeg: 4,
  crossRatio: 0.8,
  restMs: 600,
  smoothMs: 40,
  cooldownMs: 1200,
}

/** Loose settings for setup's "nod once": anything nod-shaped, so his own nod can be measured. */
export const NOD_MEASURE: NodConfig = { ...NOD_DEFAULTS, minDeg: 1.5, maxDeg: 40, minVel: 8, maxMs: 1200, crossRatio: 1, cooldownMs: 0 }

/** What one nod looked like. */
export interface NodShape {
  /** Depth below rest, degrees. */
  depth: number
  /** From the start of the dip to the return, ms. */
  ms: number
  /** Peak downward speed, °/s. */
  vel: number
}

/** His nod's thresholds, from setup ("nod once"); stored with the other calibration values. */
export interface NodTune { minDeg: number; maxDeg: number; minVel: number; maxMs: number; from: NodShape }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/**
 * Thresholds from one measured nod: half its depth and 40% of its speed (so a
 * smaller nod than the one in setup still counts), and room for a slower one.
 */
export function tuneFromNod(n: NodShape): NodTune {
  return {
    minDeg: clamp(0.5 * n.depth, 1.5, 6),
    maxDeg: clamp(3 * n.depth, 15, 40),
    minVel: clamp(0.4 * n.vel, 8, 40),
    maxMs: clamp(1.8 * n.ms, 450, 1000),
    from: n,
  }
}

export function nodConfig(t: NodTune | null | undefined): NodConfig {
  return t ? { ...NOD_DEFAULTS, minDeg: t.minDeg, maxDeg: t.maxDeg, minVel: t.minVel, maxMs: t.maxMs } : NOD_DEFAULTS
}

export class NodDetector {
  private raw: number[] = []
  private y: number | null = null
  private rest = 0
  private hist: { t: number; y: number }[] = []
  private lastT = -Infinity
  private quietUntil = -Infinity
  private dip: { t0: number; rest: number; peak: number; vel: number; n: number; lo: number; hi: number } | null = null

  constructor(public cfg: NodConfig = NOD_DEFAULTS) {}

  reset() { this.raw = []; this.y = null; this.hist = []; this.dip = null }

  /**
   * One sample: `down` grows as the chin goes down (degrees), `cross` is the
   * other axis (yaw), optional. Returns the nod's shape when one completes.
   */
  push(t: number, down: number, cross = 0): NodShape | null {
    const c = this.cfg
    const dt = t - this.lastT
    this.lastT = t
    if (this.y === null || dt > 500) { this.reset(); this.raw = [down]; this.y = this.rest = down }
    // Clean: median of the last 3 raw samples, then a short exponential smooth.
    this.raw.push(down)
    if (this.raw.length > 3) this.raw.shift()
    const med = [...this.raw].sort((a, b) => a - b)[this.raw.length >> 1]
    const k = dt > 0 && dt <= 500 ? 1 - Math.exp(-dt / c.smoothMs) : 1
    const y = (this.y = this.y + k * (med - this.y))
    // Speed over the last ~100 ms of the cleaned signal.
    this.hist.push({ t, y })
    while (this.hist.length > 2 && t - this.hist[1].t >= 100) this.hist.shift()
    const h0 = this.hist[0]
    const vel = t > h0.t ? ((y - h0.y) * 1000) / (t - h0.t) : 0

    const d = this.dip
    if (!d) {
      const below = y - this.rest
      if (t >= this.quietUntil && below >= Math.min(c.minDeg * 0.5, 1.5) && vel >= c.minVel * 0.5) {
        this.dip = { t0: t, rest: this.rest, peak: below, vel, n: 1, lo: cross, hi: cross }
        return null
      }
      // Between nods the rest value follows posture.
      const kr = dt > 0 && dt <= 500 ? 1 - Math.exp(-dt / c.restMs) : 1
      this.rest += kr * (y - this.rest)
      return null
    }
    const depth = y - d.rest
    d.peak = Math.max(d.peak, depth)
    d.vel = Math.max(d.vel, vel)
    d.n++
    d.lo = Math.min(d.lo, cross)
    d.hi = Math.max(d.hi, cross)
    const age = t - d.t0
    if (age > c.maxMs) {
      // Still down: a look, not a nod. Rest wherever the head is now.
      this.dip = null
      this.rest = y
      return null
    }
    if (depth > d.peak * (1 - c.returnFrac)) return null
    // Back up: was that a nod?
    this.dip = null
    const crossOk = d.hi - d.lo <= Math.max(c.crossDeg, c.crossRatio * d.peak)
    if (d.peak < c.minDeg || d.peak > c.maxDeg || d.vel < c.minVel || age < c.minMs || d.n < 3 || !crossOk) return null
    this.quietUntil = t + c.cooldownMs
    return { depth: d.peak, ms: age, vel: d.vel }
  }
}
