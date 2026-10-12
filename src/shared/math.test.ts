import { describe, expect, it } from 'vitest'
import {
  FORWARD, apply, dirFromYawPitch, eulerFromRotation, poseFromMediaPipe, rotationFromEuler,
  yawPitchFromDir, type Mat3,
} from './math'

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps)

/** A MediaPipe-style 4x4 (column-major) for a camera-frame rotation and translation. */
function mpMatrix(rC: Mat3, t: [number, number, number]): number[] {
  return [
    rC[0], rC[3], rC[6], 0,
    rC[1], rC[4], rC[7], 0,
    rC[2], rC[5], rC[8], 0,
    t[0], t[1], t[2], 1,
  ]
}
/** Head-frame rotation in S → MediaPipe camera-frame rotation (D·R·D is its own inverse). */
const toCamera = (rS: Mat3): Mat3 => rS.map((v, k) => v * [-1, 1, -1][Math.floor(k / 3)] * [-1, 1, -1][k % 3]) as Mat3

describe('euler', () => {
  it('round-trips', () => {
    for (const e of [{ yaw: 20, pitch: -10, roll: 5 }, { yaw: -45, pitch: 30, roll: -12 }, { yaw: 0, pitch: 0, roll: 0 }]) {
      const back = eulerFromRotation(rotationFromEuler(e))
      close(back.yaw, e.yaw); close(back.pitch, e.pitch); close(back.roll, e.roll)
    }
  })

  it('uses user-facing signs: yaw right, pitch up, roll right-ear-down', () => {
    expect(apply(rotationFromEuler({ yaw: 20, pitch: 0, roll: 0 }), FORWARD)[0]).toBeGreaterThan(0)
    expect(apply(rotationFromEuler({ yaw: 0, pitch: 20, roll: 0 }), FORWARD)[1]).toBeGreaterThan(0)
    // Right ear down: the head's right axis (+x) tilts downward.
    expect(apply(rotationFromEuler({ yaw: 0, pitch: 0, roll: 20 }), [1, 0, 0])[1]).toBeLessThan(0)
  })

  it('yaw/pitch ↔ direction', () => {
    const d = dirFromYawPitch(30, -15)
    const r = yawPitchFromDir(d)
    close(r.yaw, 30); close(r.pitch, -15)
    const viaR = apply(rotationFromEuler({ yaw: 30, pitch: -15, roll: 0 }), FORWARD)
    for (let i = 0; i < 3; i++) close(viaR[i], d[i])
  })
})

describe('poseFromMediaPipe', () => {
  it('a face looking straight at the camera is identity, in front of the screen', () => {
    const p = poseFromMediaPipe(mpMatrix([1, 0, 0, 0, 1, 0, 0, 0, 1], [3, -8, -60]))
    const I = [1, 0, 0, 0, 1, 0, 0, 0, 1]
    p.R.forEach((v, i) => close(v, I[i]))
    // Camera +x (image right) is the user's left, so x flips; z flips to "toward the user".
    expect(p.t).toEqual([-3, -8, 60])
  })

  it('turning right in the camera image reads as yaw right', () => {
    // Turning right moves the nose toward the user's right = the camera's -x.
    const rS = rotationFromEuler({ yaw: 25, pitch: 10, roll: -5 })
    const p = poseFromMediaPipe(mpMatrix(toCamera(rS), [0, 0, -55]))
    const e = eulerFromRotation(p.R)
    close(e.yaw, 25, 1e-6); close(e.pitch, 10, 1e-6); close(e.roll, -5, 1e-6)
    const noseC = apply(toCamera(rS), [0, 0, 1])
    expect(noseC[0]).toBeLessThan(0)
  })

  it('detects a row-major layout too', () => {
    const rS = rotationFromEuler({ yaw: -15, pitch: 5, roll: 0 })
    const c = mpMatrix(toCamera(rS), [2, 1, -70])
    const rowMajor = [0, 1, 2, 3].flatMap(i => [0, 1, 2, 3].map(j => c[j * 4 + i]))
    const a = poseFromMediaPipe(c), b = poseFromMediaPipe(rowMajor)
    for (let i = 0; i < 9; i++) close(a.R[i], b.R[i])
    expect(b.t).toEqual(a.t)
  })

  it('depthScale scales distance only', () => {
    const p = poseFromMediaPipe(mpMatrix([1, 0, 0, 0, 1, 0, 0, 0, 1], [4, 2, -50]), 1.2)
    expect(p.t).toEqual([-4, 2, 60])
  })
})
