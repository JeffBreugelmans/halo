/**
 * The G2 HUD as a text canvas: place glyphs at pixel positions, get back the
 * string for one full-screen text container.
 *
 * Same technique as confetti-engine's confettiLayerText (device-proven):
 * one text row per 27 px line, horizontal position built from 5 px spaces.
 * The font is proportional AND kerned (headgames CLAUDE.md), so the running
 * x is re-measured with pretext after every append instead of summed, which
 * keeps rounding error from drifting along a row.
 *
 * Resolution is therefore ~5 px horizontally and 27 px vertically. Halving
 * the vertical step needs a second container offset by 14 px (confetti does
 * this); not needed until tracking noise drops below one row.
 */
import { getTextWidth } from '@evenrealities/pretext'

export const SCREEN_W = 576
export const SCREEN_H = 288
/** LVGL line height is fixed at 27 px, so 288/27 = 10 usable rows. */
export const LINE_H = 27
export const ROWS = Math.floor(SCREEN_H / LINE_H)

/**
 * Glyphs device-confirmed to render (conferences docs/GLYPH_TEST.md, via
 * confetti-engine). Anything else may show as tofu — test before trusting.
 */
export const GLYPH = {
  dot: '●',
  diamond: '◆',
  star: '★',
  bullet: '•',
  mid: '·',
  cross: '×',
  dash: '─',
} as const

export interface HudItem {
  /** Pixel x of the item's centre (align 'center') or left edge (align 'left'). */
  x: number
  /** Pixel y; selects the row floor(y / 27). Use rowY(r) for text rows. */
  y: number
  text: string
  align?: 'center' | 'left'
}

const SPACE_W = getTextWidth(' ') || 5

export function textWidth(s: string): number {
  return getTextWidth(s) || s.length * 12
}

/** Centre y of a text row, for HudItem.y. */
export const rowY = (r: number) => r * LINE_H + LINE_H / 2

/**
 * Items → container text. Painter's order: where two items overlap on a row,
 * the LATER one wins. Off-screen items are dropped.
 */
export function composeFrame(items: HudItem[]): string {
  const byRow: { left: number; right: number; text: string }[][] = Array.from({ length: ROWS }, () => [])
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    const r = Math.floor(it.y / LINE_H)
    if (r < 0 || r >= ROWS) continue
    const w = textWidth(it.text)
    const left = it.align === 'left' ? it.x : it.x - w / 2
    if (left < 0 || left + w > SCREEN_W) continue
    // One space of clearance, so the space-snapping below cannot merge two items.
    if (byRow[r].some(o => left < o.right + SPACE_W && left + w + SPACE_W > o.left)) continue
    byRow[r].push({ left, right: left + w, text: it.text })
  }
  const lines = byRow.map(row => {
    row.sort((a, b) => a.left - b.left)
    let line = ''
    let cur = 0
    for (const { left, text } of row) {
      const n = Math.max(0, Math.round((left - cur) / SPACE_W))
      line += ' '.repeat(n) + text
      cur = getTextWidth(line) || cur + n * SPACE_W + textWidth(text)
    }
    return line.trimEnd()
  })
  // A text container's content must not be empty.
  return lines.join('\n').trimEnd() || ' '
}

/**
 * Inverse of composeFrame, for the laptop-side preview: where each visible
 * character lands on the 576x288 display, as the glasses would lay it out.
 */
export function layoutFrame(text: string): { x: number; y: number; ch: string }[] {
  const out: { x: number; y: number; ch: string }[] = []
  text.split('\n').forEach((line, r) => {
    const chars = Array.from(line)
    let prefix = ''
    for (const ch of chars) {
      if (ch !== ' ') out.push({ x: getTextWidth(prefix), y: r * LINE_H, ch })
      prefix += ch
    }
  })
  return out
}

/** UTF-8 byte length — the number the host actually cares about. */
export function byteLength(s: string): number {
  return new TextEncoder().encode(s).length
}
