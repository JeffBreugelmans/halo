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
  /**
   * Trim the characters that fall off a display edge instead of dropping the
   * whole item. World-locked text that slides out of view should be cut by
   * the edge, not blink out.
   */
  clip?: boolean
}

export const SPACE_W = getTextWidth(' ') || 5

export function textWidth(s: string): number {
  return getTextWidth(s) || s.length * 12
}

/**
 * Make outside text (notifications, pasted notes, document headings) safe to
 * draw on one HUD row:
 * - Common typographic characters become their ASCII look-alikes, since only
 *   GLYPH is device-confirmed (— and – become -, curly quotes become straight
 *   ones, … becomes ..., and NBSP becomes a space).
 * - Every run of whitespace, line breaks included, becomes one space. A '\n'
 *   inside an item would otherwise split its row and shift the whole frame down.
 * - Control characters are dropped.
 * Emoji and other non-ASCII characters are kept: they may show as tofu, but
 * they are the user's own text.
 */
export function hudSafe(text: string): string {
  return text
    .replace(/[–—−]/g, '-')
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/…/g, '...')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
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
    // A line break inside an item would split its row and push every later row down.
    let text = /[\r\n]/.test(it.text) ? it.text.replace(/[\r\n]+/g, ' ') : it.text
    let w = textWidth(text)
    let left = it.align === 'left' ? it.x : it.x - w / 2
    if (it.clip && (left < 0 || left + w > SCREEN_W)) {
      const c = clipToScreen(text, left)
      if (!c) continue
      ;({ text, left } = c)
      w = textWidth(text)
    }
    if (left < 0 || left + w > SCREEN_W) continue
    // One space of clearance, so the space-snapping below cannot merge two items.
    if (byRow[r].some(o => left < o.right + SPACE_W && left + w + SPACE_W > o.left)) continue
    byRow[r].push({ left, right: left + w, text })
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
 * Drop characters that lie off the left or right display edge. Widths are
 * re-measured on the remaining string (the font is kerned), and the left
 * edge moves by however much the dropped prefix was worth. Leading and
 * trailing spaces left by the cut are removed too. Null if nothing is left.
 */
export function clipToScreen(text: string, left: number): { text: string; left: number } | null {
  const full = textWidth(text)
  let chars = Array.from(text)
  let x = left
  while (chars.length && (x < 0 || chars[0] === ' ')) {
    chars = chars.slice(1)
    x = left + full - textWidth(chars.join(''))
  }
  while (chars.length && (x + textWidth(chars.join('')) > SCREEN_W || chars[chars.length - 1] === ' ')) chars.pop()
  return chars.length ? { text: chars.join(''), left: x } : null
}

/**
 * Greedy word wrap to a pixel width. Blank lines are kept; over-long words are
 * broken. Splits by code point, so an emoji is never cut in half. `maxPx` can
 * be a width per output line (0-based), e.g. narrower beside a corner icon.
 */
export function wrapText(text: string, maxPx: number | ((line: number) => number)): string[] {
  const out: string[] = []
  const max = () => (typeof maxPx === 'number' ? maxPx : maxPx(out.length))
  for (const para of text.replace(/\r/g, '').split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const cand = line ? `${line} ${word}` : word
      if (textWidth(cand) <= max()) { line = cand; continue }
      if (line) out.push(line)
      let chars = Array.from(word)
      while (chars.length > 1 && textWidth(chars.join('')) > max()) {
        let n = chars.length - 1
        while (n > 1 && textWidth(chars.slice(0, n).join('')) > max()) n--
        out.push(chars.slice(0, n).join(''))
        chars = chars.slice(n)
      }
      line = chars.join('')
    }
    out.push(line)
  }
  return out
}

/**
 * Cut a line to a pixel width, marking the cut with '...'. Code-point safe. If
 * even '...' does not fit, returns as many dots as do (possibly '').
 */
export function truncate(text: string, maxPx: number): string {
  if (textWidth(text) <= maxPx) return text
  const chars = Array.from(text)
  let n = chars.length
  while (n > 0 && textWidth(chars.slice(0, n).join('').trimEnd() + '...') > maxPx) n--
  if (n === 0) {
    let dots = '...'
    while (dots && textWidth(dots) > maxPx) dots = dots.slice(1)
    return dots
  }
  return chars.slice(0, n).join('').trimEnd() + '...'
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
