import { describe, expect, it } from 'vitest'
import { rotationFromEuler } from '../shared/math'
import { composeFrame, layoutFrame } from '../shared/hud'
import { frameItems, type FrameInput } from './frames'
import { screenPoint } from './geometry'

const base: FrameInput = {
  mode: 'test',
  clock: 0,
  pose: null,
  hud: { hfovDeg: 25, aim: { yaw: 0, pitch: 0, roll: 0 }, eyeOffset: [0, 0, 0] },
  screen: { widthCm: 30, cameraAboveTopCm: 1, pxW: 1920, pxH: 1080 },
  outsetCm: 1.5,
  outline: false,
  status: '',
}
const glyphs = (inp: FrameInput, ch: string) => layoutFrame(composeFrame(frameItems(inp))).filter(g => g.ch === ch)

describe('frameItems', () => {
  it('test pattern draws all four corner dots, with or without the status row', () => {
    expect(glyphs(base, '●')).toHaveLength(4)
    expect(glyphs({ ...base, status: 'test 6fps' }, '●')).toHaveLength(4)
  })

  it('world mode: looking at a corner puts its marker mid-display', () => {
    const t: [number, number, number] = [0, -10, 55]
    const tl = screenPoint(base.screen, 0, 0)
    const corner: [number, number, number] = [tl[0] - 1.5, tl[1] + 1.5, 0]
    const d = [corner[0] - t[0], corner[1] - t[1], corner[2] - t[2]]
    const yaw = (Math.atan2(d[0], -d[2]) * 180) / Math.PI
    const pitch = (Math.asin(d[1] / Math.hypot(d[0], d[1], d[2])) * 180) / Math.PI
    const pose = { R: rotationFromEuler({ yaw, pitch, roll: 0 }), t }
    const dots = glyphs({ ...base, mode: 'world', pose }, '●')
    expect(dots.length).toBeGreaterThanOrEqual(1)
    expect(dots.some(g => Math.abs(g.x - 288) < 20 && Math.abs(g.y - 135) < 30)).toBe(true)
  })
})
