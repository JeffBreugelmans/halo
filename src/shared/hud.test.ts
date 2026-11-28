import { describe, expect, it } from 'vitest'
import { LINE_H, ROWS, composeFrame, layoutFrame, rowY, textWidth, wrapText } from './hud'

describe('composeFrame', () => {
  it('places glyphs within a few px of where they were asked for', () => {
    const asked = [
      { x: 40, y: rowY(0), text: '●' },
      { x: 300, y: rowY(0), text: '●' },
      { x: 520, y: rowY(0), text: '◆' },
      { x: 288, y: rowY(5), text: '★' },
    ]
    const laid = layoutFrame(composeFrame(asked))
    expect(laid).toHaveLength(asked.length)
    for (const a of asked) {
      const left = a.x - textWidth(a.text) / 2
      const g = laid.find(l => l.ch === a.text && Math.floor(l.y / LINE_H) === Math.floor(a.y / LINE_H) && Math.abs(l.x - left) <= 3)
      expect(g, `${a.text} at ${a.x}`).toBeDefined()
    }
  })

  it('later items win overlaps, off-screen items are dropped', () => {
    const text = composeFrame([
      { x: 100, y: rowY(2), text: '·' },
      { x: 102, y: rowY(2), text: '●' },
      { x: -20, y: rowY(2), text: '●' },
      { x: 100, y: ROWS * LINE_H + 5, text: '●' },
    ])
    const laid = layoutFrame(text)
    expect(laid.map(l => l.ch)).toEqual(['●'])
  })

  it('never returns an empty string', () => {
    expect(composeFrame([])).toBe(' ')
  })
})

describe('wrapText', () => {
  it('takes a width per line, e.g. narrower beside a corner icon', () => {
    const text = 'one two three four five six seven eight nine ten'
    const narrow = textWidth('one two')
    const lines = wrapText(text, i => (i === 0 ? narrow : 10_000))
    expect(lines).toEqual(['one two', 'three four five six seven eight nine ten'])
    expect(wrapText(text, 10_000)).toEqual([text])
  })
})
