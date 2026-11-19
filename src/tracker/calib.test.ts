import { describe, expect, it } from 'vitest'
import { rotationFromEuler, type Pose, type Vec3 } from '../shared/math'
import { SCREEN_H, SCREEN_W } from '../shared/hud'
import { aimAt, projectToHud, screenPoint, type HudModel } from './geometry'
import { CALIB_POINTS, PoseHistory, glyphCentre, solveCalibration, type CalibSample } from './calib'

const screen = { widthCm: 30, cameraAboveTopCm: 1, pxW: 1920, pxH: 1080 }
const target = screenPoint(screen, 960, 540)

/** The display the "user" really has; the solver starts from the spec guess. */
const truth: HudModel = { hfovDeg: 21.3, aim: { yaw: 2.5, pitch: -4, roll: 1.5 }, eyeOffset: [0, 0, 0] }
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

function samples(noisePx = 0, seed = 1): CalibSample[] {
  let s = seed
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2
  return CALIB_POINTS.map((p, i) => {
    const px = glyphCentre(p)
    const t: Vec3 = [rnd() * 4, -9 + rnd() * 3, 55 + rnd() * 5]
    const pose = tapFor(px, t, rnd() * 3 + i * 0)
    return { pose, hud: { x: px.x + rnd() * noisePx, y: px.y + rnd() * noisePx }, target }
  })
}

describe('solveCalibration', () => {
  it('recovers aim, roll and FOV exactly from clean taps', () => {
    const r = solveCalibration(samples(), guess)
    expect(r.rmsPx).toBeLessThan(0.05)
    expect(r.hfovDeg).toBeCloseTo(truth.hfovDeg, 1)
    expect(r.aim.yaw).toBeCloseTo(truth.aim.yaw, 1)
    expect(r.aim.pitch).toBeCloseTo(truth.aim.pitch, 1)
    expect(r.aim.roll).toBeCloseTo(truth.aim.roll, 1)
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
})
