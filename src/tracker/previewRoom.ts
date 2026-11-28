/**
 * The preview's room view (tracker.html?preview): a front-on map of the
 * screen plane around the laptop, with the HUD window under it.
 *
 * Why: in preview the mouse is the head. Mapped onto the physical screen (the
 * sim head outside preview), the mouse can only reach the top of the browser's
 * page, a little below the screen's top edge, so the icons above the laptop
 * (repos, spark, events) were out of reach. Here the page itself is the room:
 * the laptop sits low in the map with headroom above the top row, and the
 * mouse points at a spot on the screen plane, so looking up is moving up.
 *
 * Everything here is pure (no DOM), so the layout is tested at laptop sizes.
 */
import type { Vec3 } from '../shared/math'

export interface Rect { x: number; y: number; w: number; h: number }

/** World box on the screen plane (cm, S frame: x right, y up). */
export interface Bounds { left: number; right: number; top: number; bottom: number }

/** Room above, HUD window (2:1) below, both inside the viewport under the banner. */
export function previewLayout(vw: number, vh: number, bannerBottom: number): { room: Rect; hud: Rect } {
  const pad = 12, gap = 10
  const free = vh - bannerBottom - 2 * pad - gap
  // The HUD gets at most 45% of the height (and at most 2x the glasses' 576 x 288).
  const hudH = Math.max(120, Math.min((vw - 2 * pad) / 2, 576, free * 0.45))
  const hudW = hudH * 2
  const hud = { x: (vw - hudW) / 2, y: vh - pad - hudH, w: hudW, h: hudH }
  const room = { x: pad, y: bannerBottom + pad, w: vw - 2 * pad, h: Math.max(80, hud.y - gap - bannerBottom - pad) }
  return { room, hud }
}

/**
 * What the room must show: the screen, every icon, and margin around them, with
 * extra headroom above the top row so its open box is reachable from below and above.
 */
export function roomBounds(screenTL: Vec3, screenBR: Vec3, anchors: Vec3[], margin = 8, headroom = 10): Bounds {
  const xs = [screenTL[0], screenBR[0], ...anchors.map(a => a[0])]
  const ys = [screenTL[1], screenBR[1], ...anchors.map(a => a[1])]
  return {
    left: Math.min(...xs) - margin,
    right: Math.max(...xs) + margin,
    top: Math.max(...ys) + headroom,
    bottom: Math.min(...ys) - margin / 2,
  }
}

/** Uniform scale that fits `b` in `r`, centred; maps both ways, also outside the box. */
export function roomView(b: Bounds, r: Rect) {
  const k = Math.min(r.w / (b.right - b.left), r.h / (b.top - b.bottom))
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2
  const mx = (b.left + b.right) / 2, my = (b.top + b.bottom) / 2
  return {
    k,
    toClient: (p: Vec3 | [number, number]) => ({ x: cx + (p[0] - mx) * k, y: cy - (p[1] - my) * k }),
    toWorld: (x: number, y: number): Vec3 => [mx + (x - cx) / k, my - (y - cy) / k, 0],
  }
}
