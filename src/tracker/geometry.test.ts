import { describe, expect, it } from 'vitest'
import { rotationFromEuler, type Pose } from '../shared/math'
import { SCREEN_H, SCREEN_W } from '../shared/hud'
import {
  aimAt, cornerAnchors, displayForward, eyePosition, hitScreenPlane, projectToHud,
  screenPixel, screenPoint, type HudModel, type ScreenSetup,
} from './geometry'

const screen: ScreenSetup = { widthCm: 30, cameraAboveTopCm: 1, pxW: 1920, pxH: 1080 }
const hud: HudModel = { hfovDeg: 25, aim: { yaw: 0, pitch: 0, roll: 0 }, eyeOffset: [0, 0, 0] }
const straight = (t: [number, number, number]): Pose => ({ R: rotationFromEuler({ yaw: 0, pitch: 0, roll: 0 }), t })

describe('screen', () => {
  it('maps pixels to cm and back', () => {
    const p = screenPoint(screen, 960, 540)
    expect(p[0]).toBeCloseTo(0)
    expect(p[1]).toBeCloseTo(-1 - 16.875 / 2)
    const back = screenPixel(screen, p)
    expect(back.sx).toBeCloseTo(960); expect(back.sy).toBeCloseTo(540)
  })

  it('places corner anchors outside the display', () => {
    const [tl, tr, br, bl] = cornerAnchors(screen, 2)
    expect(tl[0]).toBeCloseTo(-17); expect(tl[1]).toBeCloseTo(1)
    expect(tr[0]).toBeCloseTo(17)
    expect(br[1]).toBeCloseTo(-1 - 16.875 - 2)
    expect(bl[0]).toBeCloseTo(-17)
  })
})

describe('head ray', () => {
  it('looking straight ahead hits the point in front of the head', () => {
    const pose = straight([5, -10, 60])
    const hit = hitScreenPlane(eyePosition(pose, hud), displayForward(pose, hud))!
    expect(hit[0]).toBeCloseTo(5); expect(hit[1]).toBeCloseTo(-10)
  })

  it('turning right moves the hit right; looking away misses', () => {
    const pose: Pose = { R: rotationFromEuler({ yaw: 10, pitch: 0, roll: 0 }), t: [0, -10, 60] }
    const hit = hitScreenPlane(pose.t, displayForward(pose, hud))!
    expect(hit[0]).toBeCloseTo(60 * Math.tan((10 * Math.PI) / 180))
    const away: Pose = { R: rotationFromEuler({ yaw: 120, pitch: 0, roll: 0 }), t: [0, -10, 60] }
    expect(hitScreenPlane(away.t, displayForward(away, hud))).toBeNull()
  })

  it('aimAt makes the display centre ray pass through the target', () => {
    const pose: Pose = { R: rotationFromEuler({ yaw: 4, pitch: -3, roll: 2 }), t: [3, -5, 55] }
    const target = screenPoint(screen, 960, 540)
    const aimed: HudModel = { ...hud, aim: aimAt(pose, hud, target) }
    const hit = hitScreenPlane(eyePosition(pose, aimed), displayForward(pose, aimed))!
    expect(hit[0]).toBeCloseTo(target[0]); expect(hit[1]).toBeCloseTo(target[1])
    const px = projectToHud(pose, aimed, target)!
    expect(px.x).toBeCloseTo(SCREEN_W / 2); expect(px.y).toBeCloseTo(SCREEN_H / 2)
  })
})

describe('projectToHud', () => {
  it('right is right and up is up on the display', () => {
    const pose = straight([0, 0, 60])
    const right = projectToHud(pose, hud, [5, 0, 0])!
    const up = projectToHud(pose, hud, [0, 5, 0])!
    expect(right.x).toBeGreaterThan(SCREEN_W / 2); expect(right.y).toBeCloseTo(SCREEN_H / 2)
    expect(up.y).toBeLessThan(SCREEN_H / 2)
  })

  it('a point at the FOV edge lands on the display edge', () => {
    const pose = straight([0, 0, 60])
    const x = 60 * Math.tan((12.5 * Math.PI) / 180)
    expect(projectToHud(pose, hud, [x, 0, 0])!.x).toBeCloseTo(SCREEN_W)
  })

  it('turning toward a point brings it to the centre', () => {
    const pose: Pose = { R: rotationFromEuler({ yaw: 20, pitch: 0, roll: 0 }), t: [0, 0, 60] }
    const p = projectToHud(pose, hud, [60 * Math.tan((20 * Math.PI) / 180), 0, 0])!
    expect(p.x).toBeCloseTo(SCREEN_W / 2)
  })

  it('points behind the viewer are not drawn', () => {
    expect(projectToHud(straight([0, 0, 60]), hud, [0, 0, 80])).toBeNull()
  })
})
