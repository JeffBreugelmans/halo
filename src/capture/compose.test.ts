import { describe, expect, it } from 'vitest'
import { FrameGate, clampPlacement, coverFit, fileName, hudRect, pickMime, stillName, wideCrop } from './compose'

describe('FrameGate', () => {
  it('shows frames as sent when no glasses are connected', () => {
    const g = new FrameGate('auto', 0)
    g.onFrame(1, 'a'); g.onFrame(2, 'b')
    expect(g.text).toBe('b')
  })

  it('with glasses, waits for the push to be confirmed', () => {
    const g = new FrameGate('auto', 1)
    g.onFrame(1, 'first')
    expect(g.text).toBe('first') // nothing on screen yet: show at once
    g.onFrame(2, 'second'); g.onFrame(3, 'third')
    expect(g.text).toBe('first')
    g.onShown(3, true)
    expect(g.text).toBe('third')
    // A late confirmation of an older frame never steps back.
    g.onShown(2, true)
    expect(g.text).toBe('third')
    // A failed push changes nothing.
    g.onFrame(4, 'fourth'); g.onShown(4, false)
    expect(g.text).toBe('third')
  })

  it('records when the text changed', () => {
    const g = new FrameGate('sent')
    g.onFrame(1, 'a', 10); g.onFrame(2, 'a', 20); g.onFrame(3, 'b', 30)
    expect(g.at).toBe(30)
  })
})

describe('placement', () => {
  it('keeps the HUD at 2:1 and centred on cx, cy', () => {
    const r = hudRect(1920, 1080, { cx: 0.5, cy: 0.5, width: 0.5 })
    expect(r).toEqual({ x: 480, y: 540 - 240, w: 960, h: 480 })
  })
  it('clamps silly values', () => {
    expect(clampPlacement({ cx: 9, cy: Number.NaN, width: 0 })).toEqual({ cx: 1.25, cy: -0.25, width: 0.08 })
  })
})

describe('coverFit', () => {
  it('fills a portrait output from a landscape camera', () => {
    const f = coverFit(1920, 1080, 1080, 1920)
    expect(f.h).toBeCloseTo(1920)
    expect(f.w).toBeCloseTo(3413.33, 1)
    expect(f.x).toBeCloseTo((1080 - f.w) / 2)
  })
})

describe('recording format', () => {
  it('prefers mp4, falls back to webm, survives a throwing check', () => {
    expect(pickMime(t => t.startsWith('video/webm'))).toBe('video/webm;codecs=vp9,opus')
    expect(pickMime(t => t === 'video/mp4')).toBe('video/mp4')
    expect(pickMime(() => { throw new Error('no') })).toBe('')
  })
  it('names files by local time and format', () => {
    expect(fileName(new Date(2026, 10, 26, 9, 5, 7), 'video/mp4')).toBe('g2-capture-20261126-090507.mp4')
    expect(fileName(new Date(2026, 0, 2, 3, 4, 5), 'video/webm;codecs=vp9')).toBe('g2-capture-20260102-030405.webm')
  })

  it('crops stills to the HUD shape around the HUD', () => {
    // 16:9 1080p: full width, 960 tall, centred on the HUD but inside the frame.
    expect(wideCrop(1920, 1080, hudRect(1920, 1080, { cx: 0.5, cy: 0.42, width: 0.5 }))).toEqual({ x: 0, y: 0, w: 1920, h: 960 })
    expect(wideCrop(1920, 1080, hudRect(1920, 1080, { cx: 0.5, cy: 0.9, width: 0.5 }))).toEqual({ x: 0, y: 120, w: 1920, h: 960 })
    // Portrait phone: the height limits nothing, the width does.
    const c = wideCrop(1080, 1920, hudRect(1080, 1920, { cx: 0.5, cy: 0.5, width: 0.5 }))
    expect(c).toEqual({ x: 0, y: 690, w: 1080, h: 540 })
    expect(stillName(new Date(2026, 10, 26, 9, 5, 7), 'hud')).toBe('g2-still-20261126-090507-hud.png')
  })
})
