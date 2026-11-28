import { describe, expect, it } from 'vitest'
import { rotationFromEuler, type Pose, type Vec3 } from '../shared/math'
import { SCREEN_H, SCREEN_W } from '../shared/hud'
import { aimAt, projectToHud, screenPoint, type HudModel } from './geometry'
import { eulerFromRotation } from '../shared/math'
import { CALIB_POINTS, MAX_RMS_PX, PoseHistory, glyphCentre, judgeCalibration, solveCalibration, type CalibSample } from './calib'

const screen = { widthCm: 30, cameraAboveTopCm: 1, pxW: 1920, pxH: 1080 }
const target = screenPoint(screen, 960, 540)

/** The display the "user" really has (level with the head); the solver starts from the spec guess. */
const truth: HudModel = { hfovDeg: 21.3, aim: { yaw: 2.5, pitch: -4, roll: 0 }, eyeOffset: [0, 0, 0] }
const guess: HudModel = { hfovDeg: 25, aim: { yaw: 0, pitch: 0, roll: 0 }, eyeOffset: [0, 0, 0] }

/**
 * Simulate a tap: find the head rotation that puts `target` at HUD pixel
 * `px` under the true model (search over yaw/pitch, small random roll and
 * head position), like a user turning until the crosshair sits on the target.
 */
function tapFor(px: { x: number; y: number }, t: Vec3, roll: number): Pose {
  let yaw = 0, pitch = 0
  for (let i = 0; i < 60; i++) {
    const pose: Pose = { R: rotationFromEuler({ yaw, pitch, roll }), t }
    const h = projectToHud(pose, truth, target)!
    // Target right of the crosshair → turn right, below → look down. ~0.05°/px.
    yaw += (h.x - px.x) * 0.04
    pitch -= (h.y - px.y) * 0.04
  }
  return { R: rotationFromEuler({ yaw, pitch, roll }), t }
}

/**
 * noisePx: alignment error on the HUD side.
 * poseJitterDeg: tracker error on the pose side (MediaPipe jitter; after
 * averaging the pre-tap window, roughly 0.3–0.8°). Each angle gets a
 * uniform ±poseJitterDeg error.
 */
function samples(noisePx = 0, seed = 1, poseJitterDeg = 0): CalibSample[] {
  let s = seed
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2
  return CALIB_POINTS.map(p => {
    const px = glyphCentre(p)
    const t: Vec3 = [rnd() * 4, -9 + rnd() * 3, 55 + rnd() * 5]
    const pose = tapFor(px, t, rnd() * 3)
    const e = eulerFromRotation(pose.R)
    const j = () => rnd() * poseJitterDeg
    const seen: Pose = { R: rotationFromEuler({ yaw: e.yaw + j(), pitch: e.pitch + j(), roll: e.roll + j() }), t: pose.t }
    return { pose: seen, hud: { x: px.x + rnd() * noisePx, y: px.y + rnd() * noisePx }, target }
  })
}

describe('solveCalibration', () => {
  it('recovers aim and FOV exactly from clean taps, with no roll', () => {
    const r = solveCalibration(samples(), guess)
    expect(r.rmsPx).toBeLessThan(0.05)
    expect(r.hfovDeg).toBeCloseTo(truth.hfovDeg, 1)
    expect(r.aim.yaw).toBeCloseTo(truth.aim.yaw, 1)
    expect(r.aim.pitch).toBeCloseTo(truth.aim.pitch, 1)
    expect(r.aim.roll).toBe(0)
  })

  it('never fits a roll: head tilt during the taps, or an old calibration\'s roll, stays out', () => {
    // samples() already tilts the head up to ±3° per tap.
    const r = solveCalibration(samples(4, 7, 0.6), { ...guess, aim: { yaw: 1, pitch: -2, roll: 3 } })
    expect(r.aim.roll).toBe(0)
    expect(judgeCalibration(r)).toEqual({ ok: true })
  })

  it('stays close with a few px of alignment noise', () => {
    const r = solveCalibration(samples(4, 7), guess)
    expect(Math.abs(r.hfovDeg - truth.hfovDeg)).toBeLessThan(0.8)
    expect(Math.abs(r.aim.yaw - truth.aim.yaw)).toBeLessThan(0.5)
    expect(Math.abs(r.aim.pitch - truth.aim.pitch)).toBeLessThan(0.5)
    expect(r.rmsPx).toBeLessThan(6)
  })

  it('with one sample it matches the one-point aim and leaves FOV alone', () => {
    const [s] = samples().slice(0, 1)
    const r = solveCalibration([s], guess)
    expect(r.hfovDeg).toBe(25)
    const one = aimAt(s.pose, guess, target)
    // The centre crosshair sits on row 5 (y 148.5), not 144, so allow a fraction of a degree.
    expect(Math.abs(r.aim.yaw - one.yaw)).toBeLessThan(0.3)
    expect(Math.abs(r.aim.pitch - one.pitch)).toBeLessThan(0.3)
  })

  it('is accepted, and still close, with realistic tracker jitter', () => {
    // Several seeds, so one lucky draw cannot make the threshold look safe.
    for (const seed of [3, 11, 29, 47, 83]) {
      const r = solveCalibration(samples(4, seed, 0.6), guess)
      expect(judgeCalibration(r), `seed ${seed}: rms ${r.rmsPx.toFixed(1)}`).toEqual({ ok: true })
      expect(Math.abs(r.hfovDeg - truth.hfovDeg)).toBeLessThan(2.5)
      expect(Math.abs(r.aim.yaw - truth.aim.yaw)).toBeLessThan(1.5)
    }
  })

  it('rejects taps made without turning the head (all from one pose)', () => {
    const still = samples()[0].pose
    const taps = CALIB_POINTS.map(p => ({ pose: still, hud: glyphCentre(p), target }))
    const r = solveCalibration(taps, guess)
    expect(r.rmsPx).toBeGreaterThan(MAX_RMS_PX)
    expect(judgeCalibration(r).ok).toBe(false)
  })

  it('rejects a fit with one badly wrong tap', () => {
    const s = samples(2, 5)
    s[3] = { ...s[3], hud: { x: s[3].hud.x + 200, y: s[3].hud.y } }
    expect(judgeCalibration(solveCalibration(s, guess)).ok).toBe(false)
  })

  it('rejects non-finite or implausible fits', () => {
    const ok = { aim: { yaw: 0, pitch: 0, roll: 0 }, hfovDeg: 25, rmsPx: 5, errors: [5], iterations: 3 }
    expect(judgeCalibration(ok).ok).toBe(true)
    expect(judgeCalibration({ ...ok, hfovDeg: 90 }).ok).toBe(false)
    expect(judgeCalibration({ ...ok, hfovDeg: 5 }).ok).toBe(false)
    expect(judgeCalibration({ ...ok, rmsPx: NaN }).ok).toBe(false)
  })

  it('calibration points are on the display and clear of the status row', () => {
    for (const p of CALIB_POINTS) {
      const c = glyphCentre(p)
      expect(c.x).toBeGreaterThan(0); expect(c.x).toBeLessThan(SCREEN_W)
      expect(c.y).toBeGreaterThan(0); expect(c.y).toBeLessThan(SCREEN_H - 27)
    }
  })
})

describe('PoseHistory', () => {
  it('averages the window before the tap, ignoring the jerk at the tap', () => {
    const h = new PoseHistory()
    const at = (yaw: number): Pose => ({ R: rotationFromEuler({ yaw, pitch: 0, roll: 0 }), t: [0, 0, 50] })
    for (let t = 0; t <= 1000; t += 33) h.push(t, at(t > 850 ? 15 : 10))
    const p = h.around(1000)!
    const fwd = p.R[2] // sin(-yaw) term of Ry: element (0,2) = sin(-yaw)
    expect(Math.asin(-fwd) * 180 / Math.PI).toBeCloseTo(10, 5)
  })

  it('returns null with no history', () => {
    expect(new PoseHistory().around(0)).toBeNull()
  })

  const still = (): Pose => ({ R: rotationFromEuler({ yaw: 5, pitch: 0, roll: 0 }), t: [0, 0, 50] })

  it('refuses a pose from long ago (face lost, then a tap)', () => {
    const h = new PoseHistory()
    for (let t = 0; t <= 1000; t += 33) h.push(t, still())
    expect(h.around(1100)).not.toBeNull() // still in the window
    expect(h.around(1900)).not.toBeNull() // window empty, newest pose is 0.9 s old: OK
    expect(h.around(60_000)).toBeNull() // a minute later: must not calibrate against it
  })

  it('refuses to use only poses from the tap jerk (face just reappeared)', () => {
    const h = new PoseHistory()
    for (let t = 1000; t <= 1100; t += 33) h.push(t, still())
    expect(h.around(1100)).toBeNull()
  })
})
