import { describe, expect, it } from 'vitest'
import { rotationFromEuler, type Pose, type Vec3 } from '../shared/math'
import { LINE_H, SCREEN_W, clipToScreen, composeFrame, hudSafe, layoutFrame, rowY, textWidth, truncate, wrapText } from '../shared/hud'
import type { HudModel } from './geometry'
import { FocusTracker, indicator, layoutPanel, panelAt, scrollBar, spaceFrame, type Panel } from './space'
import { DEMO_NOTES, FocusTimer, Inbox, Notes, clockContent } from './content'

const hud: HudModel = { hfovDeg: 25, aim: { yaw: 0, pitch: 0, roll: 0 }, eyeOffset: [0, 0, 0] }
const head = (yaw: number, pitch = 0): Pose => ({ R: rotationFromEuler({ yaw, pitch, roll: 0 }), t: [0, -10, 55] })

/** A point straight ahead of `head(yaw, pitch)` on the screen plane. */
const ahead = (yaw: number, pitch = 0): Vec3 => [
  55 * Math.tan((yaw * Math.PI) / 180), -10 + 55 * Math.tan((pitch * Math.PI) / 180), 0,
]

const panel = (id: string, anchor: Vec3, attention?: string): Panel => ({
  id, anchor, content: { compact: `${id} c`, title: id, body: ['line one', 'line two'], attention },
})

describe('hud text helpers', () => {
  it('clips a line at the display edge instead of dropping it', () => {
    const text = 'hello world'
    const w = textWidth(text)
    const c = clipToScreen(text, -w / 2)!
    expect(c.text.length).toBeLessThan(text.length)
    expect(text.endsWith(c.text)).toBe(true)
    expect(c.left).toBeGreaterThanOrEqual(0)
    const laid = layoutFrame(composeFrame([{ x: -w / 4, y: rowY(2), text, align: 'left', clip: true }]))
    expect(laid.length).toBeGreaterThan(0)
    // Without clip the same item vanishes.
    expect(composeFrame([{ x: -w / 4, y: rowY(2), text, align: 'left' }])).toBe(' ')
    expect(clipToScreen(text, SCREEN_W + 10)).toBeNull()
  })

  it('wraps to a pixel width, keeping blank lines and breaking long words', () => {
    const lines = wrapText('one two three four five six seven\n\nsupercalifragilisticexpialidocious', 80)
    for (const l of lines) expect(textWidth(l)).toBeLessThanOrEqual(80)
    expect(lines).toContain('')
    expect(lines.join('')).toContain('supercal')
  })

  it('truncates with an ellipsis', () => {
    const t = truncate('a fairly long line of text that will not fit', 100)
    expect(t.endsWith('...')).toBe(true)
    expect(textWidth(t)).toBeLessThanOrEqual(100)
    expect(truncate('short', 100)).toBe('short')
  })

  const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

  it('never splits an emoji when wrapping or truncating', () => {
    const lines = wrapText('😀'.repeat(10), 30)
    expect(lines.length).toBeGreaterThan(1)
    for (const l of lines) expect(loneSurrogate.test(l), JSON.stringify(l)).toBe(false)
    expect(lines.join('')).toBe('😀'.repeat(10))
    for (let w = 20; w < 120; w += 7) expect(loneSurrogate.test(truncate('ok 😀😀😀😀😀😀', w))).toBe(false)
  })

  it('truncate never returns more than the width asked for', () => {
    for (const w of [0, 4, 6, 12, 14]) expect(textWidth(truncate('hello world', w))).toBeLessThanOrEqual(Math.max(w, 0) || 0)
  })

  it('hudSafe flattens line breaks and typographic characters', () => {
    expect(hudSafe('spatialG2 — Plan')).toBe('spatialG2 - Plan')
    expect(hudSafe('commit abc\n\n  fix: “quotes”…\ttab')).toBe('commit abc fix: "quotes"... tab')
    expect(hudSafe('  \n ')).toBe('')
  })

  it('a line break inside an item cannot shift later rows', () => {
    const f = composeFrame([
      { x: 8, y: rowY(1), text: 'one\ntwo', align: 'left' },
      { x: 8, y: rowY(2), text: 'row2', align: 'left' },
    ])
    const rows = f.split('\n')
    expect(rows[1]).toContain('one two')
    expect(rows[2]).toContain('row2')
  })
})

/** Rows of the composed frame, the way the glasses receive them. */
const composedRows = (items: Parameters<typeof composeFrame>[0]) => composeFrame(items).split('\n')

describe('panels as the glasses see them (composed)', () => {
  it('every notes line survives next to the scroll bar, on every page', () => {
    const notes = new Notes(DEMO_NOTES)
    const W = 260, R = 6
    for (let page = 0; page < notes.pages(W, R); page++) {
      notes.page = page
      const p: Panel = {
        id: 'notes', anchor: [0, 0, 0], content: notes.content(W, R),
        scroll: { first: page * R, visible: R, total: notes.lines(W).length },
      }
      const l = layoutPanel(p, { x: 288, y: rowY(4) }, true)
      const text = composeFrame(l.items)
      for (const line of p.content.body) if (line.trim()) expect(text, `page ${page}: "${line}"`).toContain(line)
      // And the bar itself is there: one glyph per visible row.
      const barGlyphs = [...text].filter(ch => ch === '●' || ch === '·').length
      expect(barGlyphs).toBe(R)
    }
  })

  it('every inbox line survives next to the scroll bar', () => {
    const inbox = new Inbox()
    for (let i = 0; i < 8; i++) inbox.push({ from: 'CI', text: `build ${i} passed on main after a very long pipeline run`, at: 0 })
    const c = inbox.content(0, 300, 4)
    const p: Panel = { id: 'inbox', anchor: [0, 0, 0], content: c, scroll: { first: 0, visible: 4, total: 8 } }
    const text = composeFrame(layoutPanel(p, { x: 288, y: rowY(4) }, true).items)
    for (const line of c.body) expect(text).toContain(line)
  })

  it('a multi-line /notify message stays on one inbox row', () => {
    const inbox = new Inbox()
    inbox.push({ from: 'git', text: 'commit 1a2b3c\nAuthor: someone\n\n    Fix the thing', at: 0 })
    inbox.push({ from: 'CI', text: 'second', at: 0 })
    const c = inbox.content(0, 400, 4)
    expect(c.body.every(l => !/[\n\r\t]/.test(l))).toBe(true)
    const rows = composedRows(layoutPanel({ id: 'inbox', anchor: [0, 0, 0], content: c }, { x: 288, y: rowY(4) }, true).items)
    expect(rows.findIndex(r => r.includes('second'))).toBe(rows.findIndex(r => r.includes('commit')) - 1)
    inbox.push({ from: 'x', text: ' \n ', at: 0 })
    expect(inbox.messages).toHaveLength(2) // blank messages are ignored
  })
})

describe('panels', () => {
  it('compact is one line; expanded has a header, body and a scroll bar when needed', () => {
    const p = { ...panel('notes', [0, 0, 0]), scroll: { first: 0, visible: 2, total: 6 } }
    const c = layoutPanel(p, { x: 288, y: 100 }, false)
    expect(c.items).toHaveLength(1)
    const e = layoutPanel(p, { x: 288, y: 100 }, true)
    expect(e.items[0].text).toContain('notes')
    expect(e.items.filter(i => i.text === '●' || i.text === '·')).toHaveLength(2)
    expect(e.rect.y1 - e.rect.y0).toBe(3 * LINE_H)
  })

  it('scroll bar thumb moves from top to bottom', () => {
    const top = scrollBar(0, 0, 6, { first: 0, visible: 3, total: 12 })
    const bottom = scrollBar(0, 0, 6, { first: 9, visible: 3, total: 12 })
    expect(top[0].text).toBe('●')
    expect(bottom[5].text).toBe('●')
    expect(top[5].text).toBe('·')
    expect(scrollBar(0, 0, 6, { first: 0, visible: 6, total: 4 })).toEqual([])
  })

  it('a panel straight ahead is hit; one 30° away is not', () => {
    const ps = [panel('a', ahead(0)), panel('b', ahead(30))]
    const layouts = ps.map(p => layoutPanel(p, { x: p.id === 'a' ? 288 : 900, y: 144 }, false))
    expect(panelAt(layouts, null)).toBe('a')
  })

  it('focus needs a dwell, survives a short glance away, and releases later', () => {
    const f = new FocusTracker(250, 700)
    expect(f.update('a', 0)).toBeNull()
    expect(f.update('a', 300)).toBe('a')
    expect(f.update(null, 400)).toBe('a')
    expect(f.update('a', 500)).toBe('a')
    expect(f.update(null, 600)).toBe('a')
    expect(f.update(null, 1400)).toBeNull()
  })

  it('looking at a panel expands it on the HUD; looking away collapses it', () => {
    const focus = new FocusTracker(0, 0)
    const ps = [panel('clock', ahead(20))]
    const at = spaceFrame(head(20), hud, ps, [], focus, 0)
    expect(at.focused).toBe('clock')
    expect(layoutFrame(composeFrame(at.items)).map(g => g.ch).join('')).toContain('lineone')
    const away = spaceFrame(head(0), hud, ps, [], focus, 10)
    expect(away.focused).toBeNull()
  })

  it('points an indicator at an off-screen panel that wants attention', () => {
    const left = indicator(head(0), hud, ahead(-40), 'inbox 2')!
    expect(left.text.startsWith('<')).toBe(true)
    expect(left.x).toBeLessThan(50)
    const up = indicator(head(0), hud, ahead(0, 30), 'inbox 2')!
    expect(up.text.startsWith('^')).toBe(true)
    expect(indicator(head(0), hud, ahead(0), 'inbox 2')).toBeNull()
    // Behind the viewer still gets a direction.
    expect(indicator(head(170), hud, ahead(0), 'x')).not.toBeNull()
  })
})

describe('content', () => {
  it('inbox counts unread, marks read and scrolls', () => {
    const ib = new Inbox()
    ib.pushDemo(0); ib.pushDemo(0); ib.pushDemo(0)
    expect(ib.content(0, 300, 2).attention).toBe('inbox 3')
    ib.markRead()
    expect(ib.content(0, 300, 2).attention).toBeUndefined()
    ib.scrollBy(5)
    expect(ib.scroll).toBe(2)
    for (const l of ib.content(0, 120, 2).body) expect(textWidth(l)).toBeLessThanOrEqual(120)
  })

  it('notes page through wrapped text', () => {
    const n = new Notes(Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n'))
    expect(n.pages(200, 6)).toBe(4)
    n.turn(1, 200, 6)
    expect(n.content(200, 6).title).toBe('notes 2/4')
    n.turn(10, 200, 6)
    expect(n.page).toBe(3)
  })

  it('focus timer counts down, then says done, then clears', () => {
    const t = new FocusTimer(25)
    t.toggle(0)
    expect(t.label(0)).toBe('25:00')
    expect(t.label(25 * 60_000 - 61_000)).toBe('01:01')
    expect(t.label(25 * 60_000 + 1)).toBe('done')
    expect(clockContent(25 * 60_000 + 1, t).attention).toBe('timer done')
    expect(t.label(26 * 60_000 + 1)).toBeNull()
  })
})
