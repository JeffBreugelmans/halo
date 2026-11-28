/**
 * Hand gestures in front of the laptop webcam, for the open Halo card:
 *
 *   thumbs-up  yes: send the selected reply, keep an event. MediaPipe's
 *              Gesture Recognizer names it (Thumb_Up); it has to be held for
 *              holdMs (half a second) so a passing thumb doesn't count, and
 *              then Halo still waits SEND_GRACE_MS behind "sending... swipe
 *              to cancel" before anything goes out (halo.ts handGesture).
 *   swipe      no: dismiss the card or skip the event. The index finger
 *              points (extended, at least two of the other three fingers
 *              curled) and its tip moves left or right by swipeFrac of the
 *              image width within swipeMs, mostly sideways. Either direction
 *              counts, so mirroring doesn't matter. During "sending..." a
 *              swipe cancels instead.
 *   up / down  the same pointing finger moving up or down by swipeFracY of
 *              the image height, mostly vertically: moves the ◆ through the
 *              card's options or the away list, like a ring or temple swipe.
 *              At the desk these stand in for the ring's swipes, so Halo
 *              works with or without the ring; on the move the ring or the
 *              temple is the input, and hold to talk always is.
 *
 * Hands resting on the keyboard are ignored: a hand whose wrist is in the
 * bottom strip of the image (wristMaxY) or that is small in the image (far
 * away, or only fingertips peeking in) never counts. main.ts only runs the
 * hand model while a card is open, so typing never reaches it either.
 *
 * Pure: time and landmarks are passed in (21 MediaPipe hand landmarks,
 * normalised image coordinates, y down).
 */

export interface HandObs {
  /** Gesture Recognizer's top category for this hand ('Thumb_Up', 'Pointing_Up', 'None', ...). */
  gesture: string
  score: number
  /** 21 landmarks, x and y in 0..1 of the image. */
  landmarks: { x: number; y: number }[]
}

export type HandGesture = 'thumb' | 'swipe' | 'up' | 'down'

export interface HandConfig {
  /** Thumbs-up held this long fires. */
  holdMs: number
  /** Gaps in the thumbs-up (a missed frame) up to this long don't restart the hold. */
  gapMs: number
  /**
   * After a thumbs-up fires, the thumb has to be seen down (frames without it)
   * this long before the next one counts, so a held thumb can't answer the
   * next card too (Jeff, Nov 27: one thumbs-up kept two events).
   */
  rearmMs: number
  minScore: number
  /** Index tip travel, as a fraction of the image width. */
  swipeFrac: number
  /** Index tip travel up or down, as a fraction of the image height. */
  swipeFracY: number
  swipeMs: number
  /** The other axis may travel at most this × the swipe's own axis. */
  swipeCross: number
  /** A hand whose wrist is lower than this (0 top .. 1 bottom) is resting, not gesturing. */
  wristMaxY: number
  /** A hand smaller than this (wrist to middle knuckle, fraction of the width) is ignored. */
  minHand: number
  /** Nothing fires for this long after a gesture. */
  cooldownMs: number
}

export const HAND_DEFAULTS: HandConfig = {
  holdMs: 500,
  gapMs: 200,
  rearmMs: 600,
  minScore: 0.6,
  swipeFrac: 0.18,
  swipeFracY: 0.15,
  swipeMs: 500,
  swipeCross: 0.6,
  wristMaxY: 0.9,
  minHand: 0.06,
  cooldownMs: 900,
}

// Landmark indices (MediaPipe hand model).
const WRIST = 0, INDEX_PIP = 6, INDEX_TIP = 8, MIDDLE_MCP = 9
const OTHERS: [pip: number, tip: number][] = [[10, 12], [14, 16], [18, 20]]

type P = { x: number; y: number }
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y)

/** In view, near enough, and not resting at the bottom of the image. */
export function raised(h: HandObs, c: HandConfig = HAND_DEFAULTS): boolean {
  const l = h.landmarks
  if (l.length < 21) return false
  return l[WRIST].y <= c.wristMaxY && dist(l[WRIST], l[MIDDLE_MCP]) >= c.minHand
}

/**
 * What the hand model sees, for the side panel while tuning: the gesture and
 * its score for each hand, and why a hand doesn't count. "no hand in view"
 * when there is none.
 */
export function describeHands(hands: HandObs[], c: HandConfig = HAND_DEFAULTS): string {
  if (!hands.length) return 'no hand in view'
  return hands.map(h => {
    const l = h.landmarks
    const what = `${h.gesture} ${h.score.toFixed(2)}`
    if (l.length < 21) return what
    if (l[WRIST].y > c.wristMaxY) return `${what}, too low (raise it)`
    if (dist(l[WRIST], l[MIDDLE_MCP]) < c.minHand) return `${what}, too small (closer)`
    if (h.gesture === 'Thumb_Up') return h.score >= c.minScore ? `${what}, thumbs-up` : `${what}, thumb unsure`
    return pointing(h) ? `${what}, pointing` : what
  }).join(' · ')
}

/** Index finger out, at least two of the other three curled. */
export function pointing(h: HandObs): boolean {
  const l = h.landmarks
  if (l.length < 21) return false
  const w = l[WRIST]
  const out = (pip: number, tip: number) => dist(w, l[tip]) > 1.15 * dist(w, l[pip])
  const curled = (pip: number, tip: number) => dist(w, l[tip]) < 1.05 * dist(w, l[pip])
  if (!out(INDEX_PIP, INDEX_TIP)) return false
  return OTHERS.filter(([p, t]) => curled(p, t)).length >= 2
}

export class HandGestures {
  private thumbSince: number | null = null
  private thumbLast = -Infinity
  /** A thumbs-up fired; it must be lowered (rearmMs without it) before the next one counts. */
  private thumbSpent = false
  /** Since when the frames have shown no thumbs-up (null while one shows, or after a reset). */
  private noThumbSince: number | null = null
  private trail: { t: number; x: number; y: number }[] = []
  private quietUntil = -Infinity

  constructor(public cfg: HandConfig = HAND_DEFAULTS) {}

  /**
   * The model stopped running (no card open). A spent thumb stays spent: the
   * thumb may still be up when it starts again, so it has to be seen down first.
   */
  reset() { this.thumbSince = null; this.trail = []; this.noThumbSince = null }

  /** 0..1 while a thumbs-up is being held, for a hold bar. */
  thumbProgress(now: number): number {
    return this.thumbSince === null || this.thumbSpent ? 0 : Math.min(1, (now - this.thumbSince) / this.cfg.holdMs)
  }

  /** One camera frame's hands (empty when none). */
  push(t: number, hands: HandObs[]): HandGesture | null {
    const c = this.cfg
    const up = hands.filter(h => raised(h, c))
    const thumb = up.some(h => h.gesture === 'Thumb_Up' && h.score >= c.minScore)
    const point = up.find(h => pointing(h) && h.gesture !== 'Thumb_Up')

    // Thumbs-up: held, with small gaps forgiven.
    if (thumb) {
      if (this.thumbSince === null || t - this.thumbLast > c.gapMs) this.thumbSince = t
      this.thumbLast = t
      this.noThumbSince = null
    } else {
      if (t - this.thumbLast > c.gapMs) this.thumbSince = null
      this.noThumbSince ??= t
      if (t - this.noThumbSince >= c.rearmMs) this.thumbSpent = false
    }

    // Swipe: the pointing fingertip's recent path.
    if (point) {
      const tip = point.landmarks[INDEX_TIP]
      this.trail.push({ t, x: tip.x, y: tip.y })
    } else this.trail = []
    while (this.trail.length && t - this.trail[0].t > c.swipeMs) this.trail.shift()

    if (t < this.quietUntil) return null
    if (this.thumbSince !== null && !this.thumbSpent && t - this.thumbSince >= c.holdMs) {
      this.thumbSpent = true
      this.fired(t)
      return 'thumb'
    }
    const sw = this.swiped()
    if (sw) { this.fired(t); return sw }
    return null
  }

  /** The pointing fingertip's path as a swipe: sideways, up or down, or none. */
  private swiped(): 'swipe' | 'up' | 'down' | null {
    const tr = this.trail, c = this.cfg
    if (tr.length < 3) return null
    const a = tr[0]
    // Farthest point from the start on each axis, and the other axis's travel up to it.
    let bx = a, by = a
    for (const p of tr) {
      if (Math.abs(p.x - a.x) > Math.abs(bx.x - a.x)) bx = p
      if (Math.abs(p.y - a.y) > Math.abs(by.y - a.y)) by = p
    }
    const hx = Math.abs(bx.x - a.x), hy = Math.abs(bx.y - a.y)
    if (hx >= c.swipeFrac && hy <= c.swipeCross * hx) return 'swipe'
    const vy = Math.abs(by.y - a.y), vx = Math.abs(by.x - a.x)
    // Image y grows downward: a fingertip going up has a smaller y.
    if (vy >= c.swipeFracY && vx <= c.swipeCross * vy) return by.y < a.y ? 'up' : 'down'
    return null
  }

  private fired(t: number) {
    this.quietUntil = t + this.cfg.cooldownMs
    this.trail = []
  }
}
