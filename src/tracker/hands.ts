/**
 * Hand gestures in front of the laptop webcam, for the open Halo card:
 *
 *   thumbs-up  yes: send the selected reply, keep an event. MediaPipe's
 *              Gesture Recognizer names it (Thumb_Up); it has to be held for
 *              holdMs (half a second) so a passing thumb doesn't count, and
 *              then Halo still waits SEND_GRACE_MS behind "sending... tap to
 *              cancel" before anything goes out (halo.ts handGesture).
 *
 * That is the only one. The pointing-finger swipes (sideways for no, up and
 * down to move) were dropped on Nov 28: on the glasses a sideways swipe was
 * read as a yes, and the ring or touchpad does both jobs. A thumbs-up counts
 * only with the whole hand in view, so it is made at about face height.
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

export type HandGesture = 'thumb'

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
  wristMaxY: 0.9,
  minHand: 0.06,
  cooldownMs: 900,
}

// Landmark indices (MediaPipe hand model).
const WRIST = 0, MIDDLE_MCP = 9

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
    return what
  }).join(' · ')
}

export class HandGestures {
  private thumbSince: number | null = null
  private thumbLast = -Infinity
  /** A thumbs-up fired; it must be lowered (rearmMs without it) before the next one counts. */
  private thumbSpent = false
  /** Since when the frames have shown no thumbs-up (null while one shows, or after a reset). */
  private noThumbSince: number | null = null
  private quietUntil = -Infinity

  constructor(public cfg: HandConfig = HAND_DEFAULTS) {}

  /**
   * The model stopped running (no card open). A spent thumb stays spent: the
   * thumb may still be up when it starts again, so it has to be seen down first.
   */
  reset() { this.thumbSince = null; this.noThumbSince = null }

  /** 0..1 while a thumbs-up is being held, for a hold bar. */
  thumbProgress(now: number): number {
    return this.thumbSince === null || this.thumbSpent ? 0 : Math.min(1, (now - this.thumbSince) / this.cfg.holdMs)
  }

  /** One camera frame's hands (empty when none). */
  push(t: number, hands: HandObs[]): HandGesture | null {
    const c = this.cfg
    const thumb = hands.some(h => raised(h, c) && h.gesture === 'Thumb_Up' && h.score >= c.minScore)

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

    if (t < this.quietUntil) return null
    if (this.thumbSince !== null && !this.thumbSpent && t - this.thumbSince >= c.holdMs) {
      this.thumbSpent = true
      this.quietUntil = t + c.cooldownMs
      return 'thumb'
    }
    return null
  }
}
