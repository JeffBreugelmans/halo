/**
 * The spatial UI: panels that hang in the room beside the monitor, pins, and
 * the HUD furniture that makes them usable (look-to-expand focus, scroll
 * bars, off-screen indicators).
 *
 * A panel is a world point (its anchor, in S) plus text. HUD text cannot
 * scale, so a panel is a block of fixed-size text rows whose position follows
 * the projection of its anchor: collapsed, its one line sits on the anchor;
 * expanded, the header + body block is centred on it. That keeps a constant
 * angular size, like a billboard.
 *
 * Focus uses the display centre as the gaze point. The camera tracks the head,
 * not the eyes, so "look at" means "point your face at". A panel whose box
 * covers the centre for dwellMs expands, and it collapses releaseMs after the
 * centre leaves it. The expanded box is larger, which gives hysteresis for free.
 *
 * Pure apart from FocusTracker's own state; time is passed in.
 */
import { GLYPH, LINE_H, ROWS, SCREEN_H, SCREEN_W, SPACE_W, rowY, textWidth, type HudItem } from '../shared/hud'
import type { Pose, Vec3 } from '../shared/math'
import { projectToHud, toDisplay, type HudModel } from './geometry'
import type { PanelContent } from './content'

export interface Panel {
  id: string
  /** World point in S at the panel's centre. */
  anchor: Vec3
  content: PanelContent
  /** Scroll state of the body, for a scroll bar down the panel's right side. */
  scroll?: ScrollState
}

export interface ScrollState { first: number; visible: number; total: number }

export interface Rect { x0: number; y0: number; x1: number; y1: number }

export interface PanelLayout { id: string; items: HudItem[]; rect: Rect; expanded: boolean }

/** The gaze point: the display centre, which is what aim/calibration align. */
export const GAZE = { x: SCREEN_W / 2, y: SCREEN_H / 2 }

/** Last text row that panels may use; the status row (ROWS - 1) is reserved. */
const LAST_ROW = ROWS - 2

const RULE = GLYPH.dash.repeat(2)

/**
 * A vertical scroll bar: a column of '·' with a '●' thumb, one glyph per row
 * from row0. Nothing when everything fits.
 */
export function scrollBar(x: number, row0: number, rows: number, s: ScrollState): HudItem[] {
  if (s.total <= s.visible || rows < 2) return []
  const thumb = Math.max(1, Math.round((rows * s.visible) / s.total))
  const frac = Math.min(1, Math.max(0, s.first / (s.total - s.visible)))
  const at = Math.round((rows - thumb) * frac)
  return Array.from({ length: rows }, (_, i) => ({
    x, y: rowY(row0 + i), text: i >= at && i < at + thumb ? GLYPH.dot : GLYPH.mid,
  }))
}

/** Lay one panel out around its projected anchor. Rows may fall off-screen; composeFrame drops them. */
export function layoutPanel(p: Panel, at: { x: number; y: number }, expanded: boolean): PanelLayout {
  const r0 = Math.floor(at.y / LINE_H)
  const top = r0 * LINE_H
  const c = p.content
  if (!expanded) {
    const w = textWidth(c.compact)
    return {
      id: p.id, expanded,
      items: [{ x: at.x, y: rowY(r0), text: c.compact, clip: true }],
      rect: { x0: at.x - w / 2, y0: top, x1: at.x + w / 2, y1: top + LINE_H },
    }
  }
  const header = `${RULE} ${c.title} ${RULE}`
  const bodyW = c.body.reduce((m, l) => Math.max(m, textWidth(l)), 0)
  const bar = p.scroll && p.scroll.total > p.scroll.visible
  // composeFrame drops an item that comes within one space of another on its
  // row, so the bar glyph needs more than SPACE_W of gap after the widest line.
  const dotW = textWidth(GLYPH.dot)
  const barW = bar ? SPACE_W + 2 + dotW : 0
  // Rounded up to 20 px so the block doesn't shift sideways every time a line's
  // width changes by a few px (the clock's seconds, the focus timer).
  const w = Math.ceil(Math.max(textWidth(header), bodyW + barW) / 20) * 20
  const left = at.x - w / 2
  const rows = Math.max(c.body.length, bar ? p.scroll!.visible : 0)
  // Expanded, the whole block is centred on the anchor row, so looking at a
  // panel brings all of it into view rather than leaving the body hanging off the bottom.
  const h0 = r0 - Math.floor((1 + rows) / 2)
  const items: HudItem[] = [{ x: at.x, y: rowY(h0), text: header, clip: true }]
  c.body.forEach((text, i) => { if (text.trim()) items.push({ x: left, y: rowY(h0 + 1 + i), text, align: 'left', clip: true }) })
  if (bar) items.push(...scrollBar(left + w - dotW / 2, h0 + 1, p.scroll!.visible, p.scroll!))
  return { id: p.id, expanded, items, rect: { x0: left, y0: h0 * LINE_H, x1: left + w, y1: (h0 + 1 + rows) * LINE_H } }
}

const inside = (r: Rect, x: number, y: number, mx: number, my: number) =>
  x >= r.x0 - mx && x <= r.x1 + mx && y >= r.y0 - my && y <= r.y1 + my

/**
 * Which panel the gaze point is on. A compact panel is a small target, so it
 * gets a generous margin; the focused panel wins ties so focus doesn't flicker
 * between neighbours.
 */
export function panelAt(layouts: PanelLayout[], focused: string | null, gaze = GAZE): string | null {
  const hits = layouts.filter(l => inside(l.rect, gaze.x, gaze.y, l.expanded ? 24 : 70, l.expanded ? 14 : 40))
  if (!hits.length) return null
  if (focused && hits.some(h => h.id === focused)) return focused
  const d = (l: PanelLayout) => Math.hypot((l.rect.x0 + l.rect.x1) / 2 - gaze.x, (l.rect.y0 + l.rect.y1) / 2 - gaze.y)
  return hits.reduce((a, b) => (d(b) < d(a) ? b : a)).id
}

/** Dwell-to-focus with a release delay. */
export class FocusTracker {
  focused: string | null = null
  /** When the current focus started (ms), for "read after a second" behaviour. */
  since = 0
  private cand: string | null = null
  private candSince = 0
  private lostSince: number | null = null

  constructor(public dwellMs = 250, public releaseMs = 700) {}

  update(hit: string | null, now: number): string | null {
    if (hit !== this.cand) { this.cand = hit; this.candSince = now }
    const dwelt = hit !== null && now - this.candSince >= this.dwellMs
    if (this.focused !== null && hit === this.focused) {
      this.lostSince = null
    } else if (dwelt) {
      this.set(hit, now)
    } else if (this.focused !== null) {
      this.lostSince ??= now
      if (now - this.lostSince >= this.releaseMs) this.set(null, now)
    }
    return this.focused
  }

  /** Focus (or unfocus) right away, without the dwell or release delay. */
  force(id: string | null, now: number) {
    if (id !== this.focused) this.set(id, now)
    this.cand = id
    this.candSince = now
    this.lostSince = null
  }

  /** What is being dwelt on but not focused yet, and for how long (for a hold-progress cue). */
  pending(now: number): { id: string; ms: number } | null {
    return this.cand !== null && this.cand !== this.focused ? { id: this.cand, ms: now - this.candSince } : null
  }

  /** How long the current focus has lasted, ms (0 when nothing is focused). */
  heldFor(now: number): number {
    return this.focused === null ? 0 : now - this.since
  }

  private set(id: string | null, now: number) {
    this.focused = id
    this.since = now
    this.lostSince = null
  }
}

/** Every panel laid out for this pose. Panels behind the viewer are skipped. */
export function layoutPanels(pose: Pose, hud: HudModel, panels: Panel[], focused: string | null): PanelLayout[] {
  const out: PanelLayout[] = []
  for (const p of panels) {
    const at = projectToHud(pose, hud, p.anchor)
    if (at) out.push(layoutPanel(p, at, p.id === focused))
  }
  return out
}

/**
 * An edge marker pointing at a panel that wants attention but is out of view:
 * "< inbox 2" on the left edge, "^ inbox 2" on the top, and so on, slid along
 * the edge toward the panel's direction.
 */
/**
 * Where world items are drawn: rows 0 to LAST_ROW. The bottom row is the
 * status row's, even when it is off, so an item there gets an edge arrow
 * instead. Halo draws its icons only where this is true, so an icon shows as
 * itself or as its arrow, never both (Jeff, Nov 27: "v chat" above "● chat (1)").
 */
export function onDisplay(at: { x: number; y: number } | null): boolean {
  return !!at && at.x >= 0 && at.x <= SCREEN_W && at.y >= 0 && at.y < (LAST_ROW + 1) * LINE_H
}

export function indicator(pose: Pose, hud: HudModel, anchor: Vec3, label: string): HudItem | null {
  const at = projectToHud(pose, hud, anchor)
  if (onDisplay(at)) return null
  const local = toDisplay(pose, hud, anchor)
  let dx = local[0], dy = -local[1]
  if (Math.hypot(dx, dy) < 1e-6) dx = -1
  const cx = SCREEN_W / 2, cy = SCREEN_H / 2
  const horizontal = Math.abs(dx) * cy >= Math.abs(dy) * cx
  if (horizontal) {
    const text = dx < 0 ? `< ${label}` : `${label} >`
    const y = Math.min(rowY(LAST_ROW), Math.max(rowY(0), cy + (dy / Math.abs(dx)) * cx))
    const w = textWidth(text)
    return { x: dx < 0 ? 6 : SCREEN_W - 6 - w, y, text, align: 'left' }
  }
  const text = dy < 0 ? `^ ${label}` : `v ${label}`
  const w = textWidth(text)
  const x = Math.min(SCREEN_W - w / 2 - 6, Math.max(w / 2 + 6, cx + (dx / Math.abs(dy)) * cy))
  return { x, y: rowY(dy < 0 ? 0 : LAST_ROW), text }
}

export interface SpaceFrame {
  items: HudItem[]
  focused: string | null
  layouts: PanelLayout[]
}

/**
 * One frame of the spatial UI. Updates `focus` (dwell/release), then lays out
 * the panels with the new focus so an expansion shows on the same frame.
 * Draw order (later wins): pins, panels, then indicators on top.
 */
export function spaceFrame(pose: Pose, hud: HudModel, panels: Panel[], pins: Vec3[], focus: FocusTracker, now: number): SpaceFrame {
  const before = focus.focused
  let layouts = layoutPanels(pose, hud, panels, before)
  const focused = focus.update(panelAt(layouts, before), now)
  if (focused !== before) layouts = layoutPanels(pose, hud, panels, focused)

  const items: HudItem[] = []
  for (const p of pins) {
    const at = projectToHud(pose, hud, p)
    if (at) items.push({ x: at.x, y: at.y, text: GLYPH.star })
  }
  for (const l of layouts) items.push(...l.items)
  for (const p of panels) {
    if (!p.content.attention) continue
    const it = indicator(pose, hud, p.anchor, p.content.attention)
    if (it) items.push(it)
  }
  return { items, focused, layouts }
}
