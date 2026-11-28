import { describe, expect, it } from 'vitest'
import { previewLayout, roomBounds, roomView } from './previewRoom'
import { Halo, sightPoint } from './halo'
import { hitScreenPlane, hudRay, poseLookingAt, screenPoint, type HudModel, type ScreenSetup } from './geometry'
import type { Vec3 } from '../shared/math'

// Browser viewports (window minus browser chrome) on common laptop screens.
const VIEWPORTS: [number, number][] = [[1366, 657], [1440, 789], [1920, 969]]
const BANNER = 38

const setup = (pxW: number, pxH: number): ScreenSetup => ({ widthCm: 30, cameraAboveTopCm: 1, pxW, pxH })

function anchors(s: ScreenSetup, gap: number): Vec3[] {
  const h = new Halo(async () => ({ offline: true }) as never, null)
  h.layout(s, gap)
  return h.views().map(v => v.anchor)
}

describe('preview room layout', () => {
  for (const [vw, vh] of VIEWPORTS) {
    for (const gap of [5, 10]) {
      it(`${vw}x${vh}, gap ${gap} cm: every icon has room around it, the HUD sits under the room`, () => {
        const { room, hud } = previewLayout(vw, vh, BANNER)
        expect(room.y).toBeGreaterThanOrEqual(BANNER)
        expect(hud.y).toBeGreaterThanOrEqual(room.y + room.h)
        expect(hud.y + hud.h).toBeLessThanOrEqual(vh)
        expect(hud.x).toBeGreaterThanOrEqual(0)
        expect(hud.x + hud.w).toBeLessThanOrEqual(vw)
        expect(hud.w / hud.h).toBeCloseTo(2)
        expect(hud.h).toBeGreaterThanOrEqual(200)

        const s = setup(vw, Math.round(vw * 10 / 16))
        const tl = screenPoint(s, 0, 0), br = screenPoint(s, s.pxW, s.pxH)
        const a = anchors(s, gap)
        const view = roomView(roomBounds(tl, br, a), room)
        // The open box is ±4.2° at about 55 cm: 4 cm. Each icon has at least that
        // much room on every side inside the room view, top row included.
        const box = 4 * view.k
        for (const p of a) {
          const c = view.toClient(p)
          expect(c.x - box).toBeGreaterThanOrEqual(room.x)
          expect(c.x + box).toBeLessThanOrEqual(room.x + room.w)
          expect(c.y - box).toBeGreaterThanOrEqual(room.y)
          expect(c.y + box).toBeLessThanOrEqual(room.y + room.h)
        }
        // The screen sits in the lower part of the room, under the top row.
        expect(view.toClient(tl).y).toBeGreaterThan(room.y + room.h * 0.3)
      })
    }
  }

  it('maps client px to the screen plane and back', () => {
    const view = roomView({ left: -40, right: 40, top: 20, bottom: -30 }, { x: 12, y: 50, w: 1000, h: 300 })
    const p = view.toWorld(321, 123)
    const c = view.toClient(p)
    expect(c.x).toBeCloseTo(321)
    expect(c.y).toBeCloseTo(123)
    expect(p[2]).toBe(0)
  })
})

describe('poseLookingAt', () => {
  const t: Vec3 = [0, -10, 55]
  const cases: { name: string; m: HudModel; sight: { yaw: number; pitch: number } | null }[] = [
    { name: 'no aim, display centre', m: { hfovDeg: 25, aim: { yaw: 0, pitch: 0, roll: 0 }, eyeOffset: [0, 0, 0] }, sight: null },
    { name: 'an aim offset and a sight line below the display', m: { hfovDeg: 23, aim: { yaw: 2, pitch: 6, roll: 1 }, eyeOffset: [0, 0, 0] }, sight: { yaw: 0.5, pitch: -3 } },
  ]
  for (const { name, m, sight } of cases) {
    it(`puts the sight point on the target (${name})`, () => {
      const at = sightPoint(m, sight)
      for (const target of [[0, 12, 0], [-30, 0, 0], [28, 15, 0], [5, -25, 0]] as Vec3[]) {
        const pose = poseLookingAt(target, t, m, at.x, at.y)
        const r = hudRay(pose, m, at.x, at.y)
        const hit = hitScreenPlane(r.origin, r.dir)!
        expect(Math.hypot(hit[0] - target[0], hit[1] - target[1])).toBeLessThan(0.05)
      }
    })
  }
})
