import { describe, expect, it } from 'vitest'
import { HandGestures, describeHands, pointing, raised, type HandObs } from './hands'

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
  it('tells a pointing index finger from an open palm and a fist', () => {
    expect(pointing(point(0.5, 0.6))).toBe(true)
    expect(pointing(palm(0.5, 0.6))).toBe(false)
    expect(pointing(hand(0.5, 0.6, [false, false, false, false, false]))).toBe(false)
  })

  it('a hand resting at the bottom of the image, or far away, is not raised', () => {
    expect(raised(point(0.5, 0.6))).toBe(true)
    expect(raised(point(0.5, 0.97))).toBe(false)
    expect(raised(point(0.5, 0.6, 0.03))).toBe(false)
  })

  it('describes what it sees for the side panel, and why a hand does not count', () => {
    expect(describeHands([])).toBe('no hand in view')
    expect(describeHands([thumbsUp()])).toBe('Thumb_Up 0.90, thumbs-up')
    expect(describeHands([point(0.5, 0.6)])).toBe('Pointing_Up 0.90, pointing')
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

describe('pointing swipes', () => {
  /** A pointing hand that travels (dx, dy) in `ms`, starting at t = 200, then holds still. */
  const move = (dx: number, dy: number, ms: number, x0 = 0.5, y0 = 0.6) => (t: number) => {
    const k = Math.max(0, Math.min(1, (t - 200) / ms))
    return [point(x0 + dx * k, y0 + dy * k)]
  }

  it('a quick sideways swipe, either way, is a dismiss', () => {
    expect(feed(move(0.25, 0, 300), 1200).map(x => x.g)).toEqual(['swipe'])
    expect(feed(move(-0.25, 0.03, 300), 1200).map(x => x.g)).toEqual(['swipe'])
  })

  it('a quick swipe up or down moves through the list', () => {
    expect(feed(move(0, -0.2, 300), 1200).map(x => x.g)).toEqual(['up'])
    expect(feed(move(0.02, 0.2, 300, 0.5, 0.4), 1200).map(x => x.g)).toEqual(['down'])
  })

  it('a slow drift across the frame is not a swipe', () => {
    expect(feed(move(0.3, 0, 2500), 3000)).toEqual([])
  })

  it('a diagonal move is neither a dismiss nor a scroll', () => {
    expect(feed(move(0.2, -0.2, 300), 1200)).toEqual([])
  })

  it('an open hand moving through the frame is not a swipe', () => {
    expect(feed(t => [palm(0.3 + Math.min(0.4, t / 1000), 0.6)], 1200)).toEqual([])
  })

  it('a pointing hand down at the keyboard is ignored', () => {
    expect(feed(move(0.3, 0, 300, 0.4, 0.95), 1200)).toEqual([])
  })

  it('a small far-away hand is ignored', () => {
    expect(feed(t => [point(0.4 + Math.min(0.3, Math.max(0, t - 200) / 1000), 0.5, 0.03)], 1200)).toEqual([])
  })

  it('one swipe and its way back count once (cooldown)', () => {
    const there = (t: number) => {
      const k = t < 200 ? 0 : t < 500 ? (t - 200) / 300 : t < 800 ? 1 - (t - 500) / 300 : 0
      return [point(0.4 + 0.25 * k, 0.6)]
    }
    expect(feed(there, 1500).map(x => x.g)).toEqual(['swipe'])
  })

  it('a thumbs-up hand moving sideways is not a swipe', () => {
    expect(feed(t => [thumbsUp(0.3 + Math.min(0.3, t / 1000), 0.6)], 400).filter(x => x.g === 'swipe')).toEqual([])
  })
})
