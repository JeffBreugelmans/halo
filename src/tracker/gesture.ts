/**
 * Head nod from the tracked pose: yes without touching anything.
 *
 *  nod    a quick dip of the chin and back, told by its shape (nod.ts:
 *         NodDetector), from the RAW pitch: a small natural nod counts, a
 *         held look down or slow drift does not. Its thresholds come from
 *         setup's "nod once" when he did it (NodTune), else NOD_DEFAULTS.
 *
 * No head shake any more (dropped Nov 27, with Jeff): a shake is a quick yaw
 * swing, and yaw is what picks the icons, so the two fight. "No" is a
 * pointing-finger swipe in front of the webcam instead (hands.ts), or the
 * ring / temple. The `Gesture` type keeps 'shake' as the name of the "no"
 * answer (halo.gesture, grab.gesture, the X key).
 * After a nod nothing fires for `cooldownMs`.
 *
 * Pure: time and angles are passed in.
 */
import { NodDetector, type NodConfig, type NodShape } from './nod'

export type Gesture = 'nod' | 'shake'

export interface GestureOptions {
  cooldownMs: number
}

export const GESTURE_DEFAULTS: GestureOptions = {
  cooldownMs: 1200,
}

export class HeadGestures {
  private quietUntil = -Infinity
  readonly nod: NodDetector
  /** The last nod's shape, for the status line. */
  lastNod: NodShape | null = null

  constructor(public opt: GestureOptions = GESTURE_DEFAULTS, nod?: NodConfig) {
    this.nod = new NodDetector(nod)
  }

  /** Apply his tuned nod thresholds (or the defaults). */
  setNod(cfg: NodConfig) { this.nod.cfg = cfg }

  reset() { this.nod.reset() }

  /**
   * One pose sample in degrees. `raw` is the unfiltered pose for the nod
   * (the filtered one flattens a quick small nod); without it the nod uses
   * yaw and pitch as given.
   */
  push(t: number, yaw: number, pitch: number, raw?: { yaw: number; pitch: number }): 'nod' | null {
    const nod = this.nod.push(t, -(raw?.pitch ?? pitch), raw?.yaw ?? yaw)
    if (t < this.quietUntil || !nod) return null
    this.lastNod = nod
    this.quietUntil = t + this.opt.cooldownMs
    return 'nod'
  }
}
