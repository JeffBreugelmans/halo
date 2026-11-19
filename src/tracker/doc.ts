/**
 * Doc scene: a long document scrolls on the laptop screen (mouse wheel,
 * arrows, or the R1 ring via the glasses). The glasses add what the screen
 * has no room for:
 *
 *  - a WORLD-LOCKED SCROLL BAR hanging beside the monitor's right edge, with
 *    a tick and label for every section, the current one marked ◆,
 *  - the headings you have scrolled past, stacked ABOVE the monitor, and the
 *    ones still to come BELOW it, as if the page carried on past the bezel
 *    (HUD text is ~3.5x screen text, so only headings carry over, not body),
 *  - private GLOSSARY NOTES: the paragraph under the head cursor gets its
 *    jargon explained beside the text column, visible only in the glasses.
 *
 * DOM-free: the caller measures the page and supplies client→world.
 */
import { GLYPH, LINE_H, SCREEN_W, SPACE_W, hudSafe, rowY, textWidth, truncate, wrapText, type HudItem } from '../shared/hud'
import type { Pose, Vec3 } from '../shared/math'
import { projectToHud, type HudModel } from './geometry'

export interface DocHeading { text: string; /** Offset from the top of the scroll content, px. */ y: number }

export interface DocGeom {
  scrollTop: number
  clientHeight: number
  scrollHeight: number
  headings: DocHeading[]
}

export interface DocHudInput {
  pose: Pose
  hud: HudModel
  geom: DocGeom
  /** World points of the scroll bar's ends (beside the monitor's right edge). */
  barTop: Vec3
  barBottom: Vec3
  /** World points at the top-centre and bottom-centre of the visible text column. */
  columnTop: Vec3
  columnBottom: Vec3
  /** Glossary note for the gazed paragraph, anchored at a world point beside the column. */
  note: { lines: string[]; anchor: Vec3; side: 'left' | 'right' } | null
}

/** Index of the section being read: the last heading above 30% of the viewport. */
export function currentSection(g: DocGeom): number {
  let cur = -1
  g.headings.forEach((h, i) => { if (h.y <= g.scrollTop + g.clientHeight * 0.3) cur = i })
  return cur
}

export function docHudItems(inp: DocHudInput): HudItem[] {
  const { pose, hud, geom: g } = inp
  const items: HudItem[] = []
  const at = (p: Vec3) => projectToHud(pose, hud, p)

  // Scroll bar: one glyph per HUD row between the projected ends.
  const t = at(inp.barTop), b = at(inp.barBottom)
  if (t && b && b.y - t.y > LINE_H) {
    const lerpX = (y: number) => t.x + ((b.x - t.x) * (y - t.y)) / (b.y - t.y)
    const frac = (y: number) => (y - t.y) / (b.y - t.y)
    const total = Math.max(1, g.scrollHeight)
    const th0 = g.scrollTop / total, th1 = (g.scrollTop + g.clientHeight) / total
    const rows: { r: number; f: number }[] = []
    for (let r = Math.ceil((t.y - LINE_H / 2) / LINE_H); rowY(r) <= b.y; r++) rows.push({ r, f: frac(rowY(r)) })
    let thumbRows = rows.filter(x => x.f >= th0 && x.f <= th1)
    if (!thumbRows.length && rows.length) {
      const mid = (th0 + th1) / 2
      thumbRows = [rows.reduce((a, c) => (Math.abs(c.f - mid) < Math.abs(a.f - mid) ? c : a))]
    }
    for (const x of rows) {
      items.push({ x: lerpX(rowY(x.r)), y: rowY(x.r), text: thumbRows.includes(x) ? GLYPH.dot : GLYPH.mid })
    }
    // Section labels right of the bar, starting more than one space clear of the
    // widest bar glyph (composeFrame drops whichever of two touching items it
    // meets first). Later items win a row, so the current section goes last:
    // its ◆ survives a neighbouring heading on the same row.
    const cur = currentSection(g)
    const gap = textWidth(GLYPH.dot) / 2 + SPACE_W + 3
    const label = (h: DocHeading, i: number): HudItem => {
      const y = t.y + (b.y - t.y) * (h.y / total)
      const mark = i === cur ? GLYPH.diamond : GLYPH.dash
      return { x: lerpX(y) + gap, y, text: truncate(`${mark} ${hudSafe(h.text)}`, 200), align: 'left', clip: true }
    }
    g.headings.forEach((h, i) => { if (i !== cur) items.push(label(h, i)) })
    if (cur >= 0) items.push(label(g.headings[cur], cur))
  }

  // Off-screen headings, stacked outward from the column's top and bottom edges.
  const above = g.headings.filter(h => h.y < g.scrollTop - 4).reverse().slice(0, 3)
  const below = g.headings.filter(h => h.y > g.scrollTop + g.clientHeight).slice(0, 3)
  const top = at(inp.columnTop), bottom = at(inp.columnBottom)
  if (top) {
    const r = Math.floor(top.y / LINE_H)
    above.forEach((h, i) => items.push({ x: top.x, y: rowY(r - 1 - i), text: truncate(`^ ${hudSafe(h.text)}`, 300), clip: true }))
  }
  if (bottom) {
    const r = Math.floor(bottom.y / LINE_H)
    below.forEach((h, i) => items.push({ x: bottom.x, y: rowY(r + 1 + i), text: truncate(`v ${hudSafe(h.text)}`, 300), clip: true }))
  }

  // Glossary note last, so it wins its rows.
  if (inp.note) {
    const a = at(inp.note.anchor)
    if (a) {
      const w = inp.note.lines.reduce((m, l) => Math.max(m, textWidth(l)), 0)
      const x = inp.note.side === 'left' ? a.x - 10 - w : a.x + 10
      const r0 = Math.floor(a.y / LINE_H)
      inp.note.lines.forEach((text, i) => items.push({ x: Math.max(0, Math.min(SCREEN_W - w, x)), y: rowY(r0 + i), text, align: 'left', clip: true }))
    }
  }
  return items
}

// ── Glossary ────────────────────────────────────────────────────────────────

export const GLOSSARY: Record<string, string> = {
  MediaPipe: "Google's on-device vision models. Face Landmarker gives 478 face points and a head transform.",
  SPAAM: 'Single Point Active Alignment Method: calibrate a see-through display by lining a crosshair up with a known target, several times.',
  'One Euro': 'Adaptive low-pass filter: heavy smoothing when still, little lag when moving.',
  ChArUco: 'A chessboard with ArUco markers in its white squares, used for camera calibration.',
  ArUco: 'Square black-and-white fiducial markers with an ID, easy for a camera to find.',
  solvePnP: "OpenCV's pose solver: known 3D points plus their image positions give the camera pose.",
  IMU: 'Inertial measurement unit. On the G2 it reports pitch and roll, but no heading.',
  yaw: 'Rotation about the vertical axis: which way you are facing.',
  FOV: 'Field of view: the angle the display covers.',
  BLE: 'Bluetooth Low Energy: the phone-to-glasses link, about 6 text frames per second.',
  WebView: "The Even App's embedded browser, which runs the glasses page.",
  HUD: 'Heads-up display. The G2 has a 576 x 288 monochrome green panel per eye.',
  relay: 'A WebSocket hub on the dev server that links the laptop page and the phone page.',
  pinhole: 'Camera model: every point projects through one centre onto an image plane.',
  fiducial: 'A printed marker designed to be found and measured by a camera.',
  latency: 'Delay from head motion to the HUD updating, about 150-250 ms here.',
  LVGL: 'The embedded graphics library behind the G2 firmware; text rows are 27 px.',
  Vite: 'The dev server and bundler; it also hosts the relay.',
  'world-locked': 'Drawn so it stays fixed in the room as your head moves, not fixed to the display.',
}

/** Glossary terms that appear in a paragraph, in order of first appearance. */
export function termsIn(text: string): string[] {
  const found: { term: string; at: number }[] = []
  for (const term of Object.keys(GLOSSARY)) {
    const m = new RegExp(`(^|[^\\w-])${term.replace(/[-]/g, '\\-')}(?![\\w])`, 'i').exec(text)
    if (m) found.push({ term, at: m.index })
  }
  return found.sort((a, b) => a.at - b.at).map(f => f.term)
}

/** Lines for a glossary note: up to two terms, wrapped to widthPx, at most maxLines. */
export function noteLines(terms: string[], widthPx: number, maxLines = 6): string[] {
  const out: string[] = []
  for (const term of terms.slice(0, 2)) {
    for (const l of wrapText(`${term}: ${GLOSSARY[term]}`, widthPx)) out.push(l)
  }
  return out.slice(0, maxLines)
}

// ── Markdown (just enough for README/PLAN) ──────────────────────────────────

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const inline = (s: string) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')

export function markdownToHtml(md: string): string {
  const out: string[] = []
  let para: string[] = []
  let list: string[] = []
  let pre: string[] | null = null
  const flush = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`)
    if (list.length) out.push(`<ul>${list.map(l => `<li>${inline(l)}</li>`).join('')}</ul>`)
    para = []; list = []
  }
  for (const raw of md.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd()
    if (pre) {
      if (line.startsWith('```')) { out.push(`<pre>${esc(pre.join('\n'))}</pre>`); pre = null } else pre.push(raw)
      continue
    }
    if (line.startsWith('```')) { flush(); pre = []; continue }
    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    if (h) { flush(); out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); continue }
    if (line.startsWith('|')) {
      flush()
      // Cells get the same inline formatting as text (inline() escapes first).
      if (!/^\|[\s|:-]+\|$/.test(line)) out.push(`<pre class="row">${line.split('|').slice(1, -1).map(c => inline(c.trim())).join('  ·  ')}</pre>`)
      continue
    }
    const li = /^\s*[-*]\s+(.*)$/.exec(line) ?? /^\s*\d+\.\s+(.*)$/.exec(line)
    if (li) { if (para.length) flush(); list.push(li[1]); continue }
    if (!line.trim()) { flush(); continue }
    if (list.length && /^\s+/.test(raw)) { list[list.length - 1] += ' ' + line.trim(); continue }
    if (list.length) flush()
    para.push(line.trim())
  }
  flush()
  return out.join('\n')
}
