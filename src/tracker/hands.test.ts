import { describe, expect, it } from 'vitest'
import { HandGestures, describeHands, raised, type HandObs } from './hands'

/**
 * A synthetic hand facing the camera, fingers up: wrist at (x, y), size h
 * (wrist to middle knuckle). `out` says which of thumb, index, middle, ring,
 * pinky are extended; the rest are curled toward the palm.
 */
function hand(x: number, y: number, out: [boolean, boolean, boolean, boolean, boolean], gesture = 'None', h = 0.1, score = 0.9): HandObs {
  const lm: { x: number; y: number }[] = [{ x, y }]
  const fx = [-0.5, -0.25, 0, 0.2, 0.4]
  for (let f = 0; f < 5; f++) {
    const bx = x + fx[f] * h
    const tip = out[f] ? 2.0 : 1.1
    // mcp, pip, dip, tip at these distances (× h) above the wrist.
    for (const d of [1.0, 1.4, f === 0 ? 1.6 : 1.7, tip]) lm.push({ x: bx, y: y - d * h })
  }
  return { gesture, score, landmarks: lm }
}
const point = (x: number, y: number, h?: number) => hand(x, y, [false, true, false, false, false], 'Pointing_Up', h)
const thumbsUp = (x = 0.5, y = 0.6) => hand(x, y, [true, false, false, false, false], 'Thumb_Up')
const palm = (x: number, y: number) => hand(x, y, [true, true, true, true, true], 'Open_Palm')

/** Feed frames every 66 ms (the hand model's rate); returns every gesture with its time. */
function feed(frame: (t: number) => HandObs[], ms: number, g = new HandGestures(), t0 = 0) {
  const got: { g: string; t: number }[] = []
  for (let t = 0; t <= ms; t += 66) {
    const r = g.push(t0 + t, frame(t))
    if (r) got.push({ g: r, t })
  }
  return got
}

describe('hand shapes', () => {
  it('a hand resting at the bottom of the image, or far away, is not raised', () => {
    expect(raised(point(0.5, 0.6))).toBe(true)
    expect(raised(point(0.5, 0.97))).toBe(false)
    expect(raised(point(0.5, 0.6, 0.03))).toBe(false)
  })

  it('describes what it sees for the side panel, and why a hand does not count', () => {
    expect(describeHands([])).toBe('no hand in view')
    expect(describeHands([thumbsUp()])).toBe('Thumb_Up 0.90, thumbs-up')
    expect(describeHands([point(0.5, 0.6)])).toBe('Pointing_Up 0.90')
    expect(describeHands([thumbsUp(0.5, 0.95)])).toBe('Thumb_Up 0.90, too low (raise it)')
    expect(describeHands([point(0.5, 0.6, 0.03)])).toBe('Pointing_Up 0.90, too small (closer)')
    expect(describeHands([palm(0.3, 0.6), thumbsUp(0.7, 0.6)])).toBe('Open_Palm 0.90 · Thumb_Up 0.90, thumbs-up')
  })
})

describe('thumbs-up', () => {
  it('fires once it has been held half a second, not before', () => {
    const got = feed(() => [thumbsUp()], 1000)
    expect(got).toHaveLength(1)
    expect(got[0].g).toBe('thumb')
    expect(got[0].t).toBeGreaterThanOrEqual(500)
    expect(got[0].t).toBeLessThan(600)
  })

  it('a thumb flashed for a third of a second does nothing', () => {
    expect(feed(t => (t < 330 ? [thumbsUp()] : []), 1500)).toEqual([])
  })

  it('held for three seconds it fires once; lowered and raised again, it fires again', () => {
    const g = new HandGestures()
    expect(feed(() => [thumbsUp()], 3000, g)).toHaveLength(1)
    expect(feed(t => (t < 700 ? [] : [thumbsUp()]), 1500, g, 3066)).toHaveLength(1)
  })

  it('a held thumb does not answer the next card: a short dropout does not re-arm it', () => {
    // Fires at ~0.5 s; then the tracking loses the thumb for 0.4 s while it is still up.
    const got = feed(t => (t > 1500 && t < 1900 ? [] : [thumbsUp()]), 4000)
    expect(got.map(x => x.g)).toEqual(['thumb'])
  })

  it('a thumb still up when the model starts again (next card) does not count until lowered', () => {
    const g = new HandGestures()
    expect(feed(() => [thumbsUp()], 1000, g)).toHaveLength(1)
    g.reset() // the card closed: the model paused
    expect(feed(() => [thumbsUp()], 2000, g, 1100)).toEqual([])
    // Lowered for 0.7 s, then raised: it counts again.
    expect(feed(t => (t < 700 ? [] : [thumbsUp()]), 1500, g, 3200)).toHaveLength(1)
  })

  it('a missed frame in the middle does not restart the hold', () => {
    const got = feed(t => (t === 264 ? [] : [thumbsUp()]), 800)
    expect(got.map(x => x.g)).toEqual(['thumb'])
    expect(got[0].t).toBeLessThan(600)
  })

  it('a thumbs-up down on the keyboard does not count', () => {
    expect(feed(() => [thumbsUp(0.5, 0.95)], 1500)).toEqual([])
  })

  it('a low-confidence thumbs-up does not count', () => {
    expect(feed(() => [hand(0.5, 0.6, [true, false, false, false, false], 'Thumb_Up', 0.1, 0.4)], 1500)).toEqual([])
  })
})

describe('no finger swipes', () => {
  it('a pointing finger swept sideways or up and down does nothing (dropped Nov 28)', () => {
    const sweep = (dx: number, dy: number) => (t: number) => [point(0.5 + Math.min(1, t / 300) * dx, 0.6 + Math.min(1, t / 300) * dy)]
    expect(feed(sweep(0.3, 0), 1200)).toEqual([])
    expect(feed(sweep(-0.3, 0), 1200)).toEqual([])
    expect(feed(sweep(0, -0.25), 1200)).toEqual([])
  })
})
