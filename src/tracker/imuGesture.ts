/**
 * Glasses-only yes and no from the G2's own IMU, for when the webcam is not
 * tracking (ring-only, or the face is lost).
 *
 * What the SDK gives (even_hub_sdk 0.0.14): `bridge.imuControl(on, pace)`
 * with a pace code P100…P1000, then sysEvents carrying `imuData: { x, y, z }`
 * as doubles. Neither the units nor the axes are documented. Jeff's own notes
 * from an earlier G2 project read the three as x = pitch, y = roll,
 * z = gravity, and there is no yaw, so a slow look left or right is invisible
 * and a head shake can't be read reliably. The IMU probe page (imu.html)
 * records labelled samples to settle the axes, units and signs; every guess
 * below lives in IMU_GESTURE so one edit applies what the probe shows.
 *
 * Two gestures, told apart by the FIRST direction pitch moves and how far:
 *   down  chin dips by at least downDeg and comes back: OK / send / keep.
 *         The bigger threshold, because a wrong send costs more.
 *   up    chin lifts by at least upDeg and comes back: dismiss / skip.
 * A nod down ends by coming back up, and a chin lift by coming back down, so
 * only the first excursion counts; the rebound falls in the cooldown.
 * A move that has not come back within windowMs (looking down at the keyboard,
 * leaning back) is not a gesture, and a move with more roll than pitch
 * (a tilt, or the wobble of a quick shake) is ignored.
 *
 * Pure: time and samples are passed in.
 */

export type ImuAxis = 'x' | 'y' | 'z'
export type ImuGesture = 'down' | 'up'

export interface ImuSample { t: number; x: number; y: number; z: number }

export interface ImuGestureConfig {
  /**
   * 'deg': the pitch and roll axes already read in degrees (Jeff's notes).
   * 'accel': x/y/z are an accelerometer's gravity vector, and pitch and roll
   * are worked out from it (atan2), in degrees.
   */
  units: 'deg' | 'accel'
  pitchAxis: ImuAxis
  rollAxis: ImuAxis
  /** +1 if pitch grows when the chin goes down, -1 if it shrinks. */
  downSign: 1 | -1
  /** Pitch must leave the resting value by this much before a gesture starts. */
  startDeg: number
  /** How far down a nod must go to count as a deliberate "yes". */
  downDeg: number
  /** How far up a chin lift must go to count as "no". */
  upDeg: number
  /** Back within this much of the resting value ends the gesture. */
  returnDeg: number
  /** Out and back within this long, or it was a look, not a gesture. */
  windowMs: number
  /** Faster than this is a bump, not a gesture. */
  minMs: number
  /** Roll may move at most this fraction of the pitch excursion. */
  rollRatio: number
  /** Nothing fires for this long after a gesture (the rebound). */
  cooldownMs: number
  /** How quickly the resting value follows slow posture changes (ms time constant). */
  restMs: number
}

/** Guesses until the probe says otherwise (TODO-JEFF, "IMU probe"). */
export const IMU_GESTURE: ImuGestureConfig = {
  units: 'deg',
  pitchAxis: 'x',
  rollAxis: 'y',
  downSign: 1,
  startDeg: 3,
  downDeg: 12,
  upDeg: 8,
  returnDeg: 4,
  windowMs: 1200,
  minMs: 120,
  rollRatio: 0.7,
  cooldownMs: 900,
  restMs: 800,
}

/**
 * The ImuReportPace code the tracker asks for. The SDK calls 100…1000
 * "pacing codes" without saying whether higher is faster; the probe shows the
 * samples per second each one gives. The SDK README's example uses 500.
 */
export const IMU_PACE = 500

const DEG = 180 / Math.PI

/** Pitch (+ = chin down) and roll from one sample, in degrees. */
export function imuAngles(s: ImuSample, c: ImuGestureConfig = IMU_GESTURE): { pitch: number; roll: number } {
  if (c.units === 'deg') return { pitch: c.downSign * s[c.pitchAxis], roll: s[c.rollAxis] }
  const other = (a: ImuAxis) => (['x', 'y', 'z'] as const).filter(k => k !== a)
  const tilt = (a: ImuAxis) => {
    const [p, q] = other(a)
    return Math.atan2(s[a], Math.hypot(s[p], s[q])) * DEG
  }
  return { pitch: c.downSign * tilt(c.pitchAxis), roll: tilt(c.rollAxis) }
}

export class ImuGestures {
  private rest: { pitch: number; roll: number } | null = null
  private lastT = 0
  /** The excursion in progress: first direction, start time, furthest pitch and roll seen. */
  private out: { dir: 1 | -1; t0: number; peak: number; roll: number; n: number } | null = null
  private quietUntil = -Infinity
  /** For the probe page: the latest angles relative to rest. */
  last = { pitch: 0, roll: 0 }

  constructor(public cfg: ImuGestureConfig = IMU_GESTURE) {}

  reset() { this.rest = null; this.out = null }

  push(s: ImuSample): ImuGesture | null {
    const c = this.cfg
    const a = imuAngles(s, c)
    const dt = this.rest ? Math.max(0, s.t - this.lastT) : 0
    this.lastT = s.t
    if (!this.rest || dt > 1000) { this.rest = { ...a }; this.out = null }
    const d = a.pitch - this.rest.pitch
    const dr = Math.abs(a.roll - this.rest.roll)
    this.last = { pitch: d, roll: a.roll - this.rest.roll }

    if (s.t < this.quietUntil) { this.follow(a, dt); return null }

    if (!this.out) {
      if (Math.abs(d) < c.startDeg) { this.follow(a, dt); return null }
      this.out = { dir: d > 0 ? 1 : -1, t0: s.t, peak: 0, roll: 0, n: 0 }
    }
    const o = this.out
    o.peak = Math.max(o.peak, d * o.dir)
    o.roll = Math.max(o.roll, dr)
    o.n++
    const age = s.t - o.t0
    if (age > c.windowMs) {
      // Out too long: a look or a new posture. Rest there, quietly.
      this.rest = { ...a }
      this.out = null
      return null
    }
    if (Math.abs(d) > c.returnDeg) return null
    // Back near rest: was that a gesture?
    this.out = null
    const need = o.dir > 0 ? c.downDeg : c.upDeg
    if (o.peak < need || age < c.minMs || o.n < 3 || o.roll > c.rollRatio * o.peak) return null
    this.quietUntil = s.t + c.cooldownMs
    return o.dir > 0 ? 'down' : 'up'
  }

  /** The resting value drifts toward slow changes (posture), never during an excursion. */
  private follow(a: { pitch: number; roll: number }, dt: number) {
    const k = 1 - Math.exp(-dt / this.cfg.restMs)
    this.rest!.pitch += k * (a.pitch - this.rest!.pitch)
    this.rest!.roll += k * (a.roll - this.rest!.roll)
  }
}

/**
 * For the probe: run the detector over a labelled take and say what it saw.
 * Returns every gesture it fired and the largest pitch excursion each way,
 * so a miss shows whether the threshold or the sign is off.
 */
export function replayTake(samples: ImuSample[], cfg: ImuGestureConfig = IMU_GESTURE) {
  const g = new ImuGestures(cfg)
  const fired: ImuGesture[] = []
  let maxDown = 0, maxUp = 0, maxRoll = 0
  for (const s of samples) {
    const r = g.push(s)
    if (r) fired.push(r)
    maxDown = Math.max(maxDown, g.last.pitch)
    maxUp = Math.max(maxUp, -g.last.pitch)
    maxRoll = Math.max(maxRoll, Math.abs(g.last.roll))
  }
  return { fired, maxDown, maxUp, maxRoll }
}
