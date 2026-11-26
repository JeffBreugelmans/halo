/**
 * Head nod and head shake from the tracked pose: yes and no without touching
 * anything. The glasses' own IMU could see a nod (pitch) but not a shake (no
 * yaw), so this is one more thing the webcam adds.
 *
 * A gesture is a quick out-and-back:
 *  nod    pitch dips (or rises) by at least `minDeg` and comes back, while yaw
 *         stays comparatively still;
 *  shake  yaw swings past the start on BOTH sides by at least 0.6 × minDeg and
 *         comes back, while pitch stays comparatively still.
 * "Comes back" means the newest sample is within `returnDeg` of the oldest one
 * in the window, so a slow look down at the keyboard (out, but not back within
 * `windowMs`) is not a nod. After a gesture the history is cleared and nothing
 * fires for `cooldownMs`.
 *
 * Pure: time and angles are passed in. Feed it the filtered pose (degrees).
 */
export type Gesture = 'nod' | 'shake'

export interface GestureOptions {
  windowMs: number
  minDeg: number
  returnDeg: number
  cooldownMs: number
  /** The other axis must move less than this fraction of the gesture axis. */
  crossRatio: number
}

export const GESTURE_DEFAULTS: GestureOptions = {
  windowMs: 1000,
  minDeg: 7,
  returnDeg: 3,
  cooldownMs: 1200,
  crossRatio: 0.6,
}

interface Sample { t: number; yaw: number; pitch: number }

export class HeadGestures {
  private s: Sample[] = []
  private quietUntil = -Infinity
  constructor(public opt: GestureOptions = GESTURE_DEFAULTS) {}

  reset() { this.s = [] }

  push(t: number, yaw: number, pitch: number): Gesture | null {
    if (t < this.quietUntil) return null
    this.s.push({ t, yaw, pitch })
    while (this.s.length && t - this.s[0].t > this.opt.windowMs) this.s.shift()
    const g = this.detect()
    if (g) {
      this.s = []
      this.quietUntil = t + this.opt.cooldownMs
    }
    return g
  }

  private detect(): Gesture | null {
    const s = this.s
    if (s.length < 5) return null
    const { minDeg, returnDeg, crossRatio } = this.opt
    const first = s[0], last = s[s.length - 1]
    const range = (k: 'yaw' | 'pitch') => {
      let lo = Infinity, hi = -Infinity
      for (const p of s) { lo = Math.min(lo, p[k]); hi = Math.max(hi, p[k]) }
      return { lo, hi, span: hi - lo }
    }
    const y = range('yaw'), p = range('pitch')

    const pitchBack = Math.abs(last.pitch - first.pitch) <= returnDeg
    const dip = Math.max(first.pitch - p.lo, p.hi - first.pitch)
    if (pitchBack && dip >= minDeg && y.span < crossRatio * p.span) return 'nod'

    const yawBack = Math.abs(last.yaw - first.yaw) <= returnDeg
    const side = 0.6 * minDeg
    if (yawBack && y.hi - first.yaw >= side && first.yaw - y.lo >= side && p.span < crossRatio * y.span) return 'shake'
    return null
  }
}
