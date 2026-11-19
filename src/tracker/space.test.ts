import { describe, expect, it } from 'vitest'
import { rotationFromEuler, type Pose, type Vec3 } from '../shared/math'
import { LINE_H, SCREEN_W, clipToScreen, composeFrame, layoutFrame, rowY, textWidth, truncate, wrapText } from '../shared/hud'
import type { HudModel } from './geometry'
import { FocusTracker, indicator, layoutPanel, panelAt, scrollBar, spaceFrame, type Panel } from './space'
import { FocusTimer, Inbox, Notes, clockContent } from './content'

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
