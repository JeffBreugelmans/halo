/**
 * What the glasses show in each mode, as HUD items. No DOM, so it is testable.
 *
 *  test     static pattern: dots in the display corners, a centre diamond and
 *           a frame counter. Checks the pipe, the HUD extents and fps.
 *  readout  live pose numbers. Turning your head and watching them lag is the
 *           quickest feel for end-to-end latency.
 *  aim      a centre mark; line it up with the target on the laptop screen
 *           and tap (or press Space). Sets HudModel.aim.
 *  calib    multi-point SPAAM: the crosshair moves between HUD positions,
 *           each aligned with the same screen target and tapped (calib.ts).
 *  world    world-locked markers beside each monitor corner (+ optional
 *           dotted outline of the monitor). The point of the whole thing.
 *  panels   clock, notes and inbox hanging beside the monitor (space.ts).
 *  map      the laptop's world map continued past the bezel (map.ts).
 *  doc      scroll bar, off-screen headings and glossary notes for the
 *           document on the laptop screen (doc.ts).
 *
 * panels/map/doc need state or DOM measurements, so the tracker computes
 * their items and passes them in as `layer`.
 */
import { type Pose, eulerFromRotation } from '../shared/math'
import { GLYPH, LINE_H, ROWS, SCREEN_H, SCREEN_W, rowY, type HudItem } from '../shared/hud'
import { cornerAnchors, outlinePoints, projectToHud, type HudModel, type ScreenSetup } from './geometry'

export const MODES = ['test', 'readout', 'aim', 'calib', 'world', 'panels', 'map', 'doc', 'halo'] as const
export type Mode = (typeof MODES)[number]

export interface FrameInput {
  mode: Mode
  /** Tenths of a second; the test pattern shows it so changes are visible at ~10 Hz. */
  clock: number
  pose: Pose | null
  hud: HudModel
  screen: ScreenSetup
  outsetCm: number
  outline: boolean
  /** Bottom-row status text, or '' for none. */
  status: string
  /** Precomputed world-layer items for panels / map / doc. */
  layer?: HudItem[]
  /** Calibration progress: the crosshair to show and how far along we are. */
  calib?: { point: HudItem; index: number; total: number; message?: string }
}

const f1 = (v: number) => (v >= 0 ? '+' : '') + v.toFixed(1)

export function frameItems(inp: FrameInput): HudItem[] {
  const items: HudItem[] = []
  const line = (r: number, text: string) => items.push({ x: 8, y: rowY(r), text, align: 'left' })

  switch (inp.mode) {
    case 'test': {
      // Text rows end at 270 px (10 x 27), not 288; the status row is the last one when shown.
      const m = 14
      const top = rowY(0), bottom = rowY(inp.status ? ROWS - 2 : ROWS - 1)
      for (const [x, y] of [[m, top], [SCREEN_W - m, top], [m, bottom], [SCREEN_W - m, bottom]])
        items.push({ x, y, text: GLYPH.dot })
      items.push({ x: SCREEN_W / 2, y: SCREEN_H / 2, text: GLYPH.diamond })
      items.push({ x: SCREEN_W / 2, y: rowY(3), text: `spatialG2 test  ${inp.clock % 1000}` })
      break
    }
    case 'readout': {
      if (!inp.pose) { line(1, 'no face'); break }
      const e = eulerFromRotation(inp.pose.R)
      const t = inp.pose.t
      line(1, `yaw ${f1(e.yaw)}   pitch ${f1(e.pitch)}`)
      line(2, `roll ${f1(e.roll)}`)
      line(4, `x ${f1(t[0])}  y ${f1(t[1])}  z ${t[2].toFixed(1)} cm`)
      break
    }
    case 'aim': {
      // The HUD sits much further away than the laptop, so with both eyes on
      // the target the diamond doubles. The midpoint is the direction the
      // tracker models (one viewpoint between the eyes); one eye shut would
      // bias the aim by half the eye spacing (about 3° at laptop distance).
      items.push({ x: SCREEN_W / 2, y: SCREEN_H / 2, text: GLYPH.diamond })
      items.push({ x: SCREEN_W / 2, y: rowY(1), text: 'both eyes open: line up the target' })
      items.push({ x: SCREEN_W / 2, y: rowY(2), text: 'midway between the two diamonds' })
      items.push({ x: SCREEN_W / 2, y: rowY(7), text: 'then tap' })
      break
    }
    case 'calib': {
      if (!inp.calib) { line(4, 'calibration done'); break }
      const { point, index, total, message } = inp.calib
      items.push(point)
      // Instructions on whichever half the crosshair is not in. Words only: a
      // second ◆ in the text would be a second crosshair to align.
      // Both eyes open, target midway between the two diamonds (see 'aim').
      const r = Math.floor(point.y / LINE_H) <= 4 ? 6 : 1
      items.push({ x: SCREEN_W / 2, y: rowY(r), text: message ?? `${index + 1}/${total}  both eyes open, tap with the target` })
      if (!message) items.push({ x: SCREEN_W / 2, y: rowY(r + 1), text: 'midway between the two diamonds' })
      if (index > 0) items.push({ x: SCREEN_W / 2, y: rowY(r + 2), text: 'swipe up: undo' })
      break
    }
    case 'panels':
    case 'map':
    case 'doc': {
      if (!inp.pose) { line(4, 'no face'); break }
      items.push(...(inp.layer ?? []))
      break
    }
    case 'halo':
      // Halo draws its own away list when there is no face.
      items.push(...(inp.layer ?? []))
      break
    case 'world': {
      if (!inp.pose) { line(4, 'no face'); break }
      if (inp.outline) {
        for (const p of outlinePoints(inp.screen, 2)) {
          const h = projectToHud(inp.pose, inp.hud, p)
          if (h) items.push({ x: h.x, y: h.y, text: GLYPH.mid })
        }
      }
      // Corners last so they win over outline dots on the same row.
      for (const p of cornerAnchors(inp.screen, inp.outsetCm)) {
        const h = projectToHud(inp.pose, inp.hud, p)
        if (h) items.push({ x: h.x, y: h.y, text: GLYPH.dot })
      }
      break
    }
  }
  if (inp.status) {
    // The status owns the last row: nothing else is drawn there.
    const top = (ROWS - 1) * LINE_H
    for (let i = items.length - 1; i >= 0; i--) if (items[i].y >= top) items.splice(i, 1)
    line(ROWS - 1, inp.status)
  }
  return items
}
