/**
 * Look and grab, on the glasses side: point at an image on the laptop with
 * your head, say where it goes, nod.
 *
 *   point    hold the touchpad with no card open: the mic opens, the tracker
 *            streams the gaze dot to the Chrome extension, which outlines the
 *            image under it;
 *   hear     release: the extension posts that image to the server, and the
 *            transcript comes back;
 *   plan     the server (Claude, or a local parser) works out what it is and
 *            where it goes;
 *   confirm  the card: "UnitedXR logo / to conferences · data/logos/... /
 *            nod to save". Nod, thumbs-up or tap goes on, a finger swipe (or X) cancels;
 *   later    "saving... tap to cancel" for SEND_GRACE_MS, like a reply;
 *   busy     the server saves or sends it, and the result shows as a toast.
 *
 * Nothing is saved or sent before the nod. Pure apart from the injected
 * server calls, so tests drive it with fakes.
 */
import { GLYPH, ROWS, hudSafe, rowY, truncate, type HudItem } from '../shared/hud'
import { GAZE } from './space'

export interface GrabCard { id: string; what: string; where: string; verb: 'save' | 'send' }
export type GrabPlan = (said: string) => Promise<GrabCard | { error: string }>
export type GrabDo = (id: string, cancel?: boolean) => Promise<{ ok: true; line: string } | { error: string }>

export const GRAB_GRACE_MS = 1500
/** A nod right as the card appears is the tail of the hold, not an answer. */
export const GRAB_GESTURE_AFTER_MS = 600
const TOAST_MS = 3000
const CARD_W = 540
const HINT_ROW = ROWS - 2

type State =
  | { k: 'idle' }
  | { k: 'point'; since: number }
  | { k: 'hear' }
  | { k: 'plan' }
  | { k: 'confirm'; card: GrabCard; since: number }
  | { k: 'later'; card: GrabCard; until: number }
  | { k: 'busy'; card: GrabCard }

export class Grab {
  private s: State = { k: 'idle' }
  private toast: { text: string; until: number } | null = null
  /** Shown while pointing: whether the Chrome extension is there to see the dot. */
  extension = true

  constructor(private plan: GrabPlan, private act: GrabDo) {}

  /** Anything to draw: a grab in progress, or its result. */
  active(now: number) { return this.s.k !== 'idle' || (!!this.toast && now < this.toast.until) }
  get pointing() { return this.s.k === 'point' }
  get hearing() { return this.s.k === 'hear' }
  /** Waiting for his nod, shake or tap. */
  get deciding() { return this.s.k === 'confirm' || this.s.k === 'later' }
  get state() { return this.s.k }

  /** Hold with no card open. */
  start(now: number): boolean {
    if (this.s.k !== 'idle') return false
    this.toast = null
    this.s = { k: 'point', since: now }
    return true
  }

  /** Release: the transcript is coming. */
  release(now: number) {
    if (this.s.k !== 'point') return
    if (now - this.s.since < 250) { this.s = { k: 'idle' }; this.say('hold, look at an image and say where it goes', now); return }
    this.s = { k: 'hear' }
  }

  /** What he said (or that speech to text failed). */
  async speech(text: string | null, now: number, error?: string) {
    if (this.s.k !== 'hear') return
    const said = hudSafe(text ?? '')
    if (!said) { this.s = { k: 'idle' }; this.say(error ? `no speech: ${error}` : "didn't catch that", now); return }
    this.s = { k: 'plan' }
    const r = await this.plan(said).catch(e => ({ error: String(e).slice(0, 60) }))
    if (this.s.k !== 'plan') return
    if ('error' in r) { this.s = { k: 'idle' }; this.say(r.error, now); return }
    this.s = { k: 'confirm', card: r, since: now }
  }

  /** Nod or tap on the card: go ahead, after a short "tap to cancel". */
  confirm(now: number): boolean {
    if (this.s.k !== 'confirm') return false
    this.s = { k: 'later', card: this.s.card, until: now + GRAB_GRACE_MS }
    return true
  }

  /** Nod (yes) or shake (no) on the card, once it has shown a moment; `force` for the Y / X keys. */
  gesture(g: 'nod' | 'shake', now: number, force = false): boolean {
    if (this.s.k === 'later' && g === 'shake') return this.cancel(now)
    if (this.s.k !== 'confirm' || (!force && now - this.s.since < GRAB_GESTURE_AFTER_MS)) return false
    return g === 'nod' ? this.confirm(now) : this.cancel(now)
  }

  /** Shake on the card, or a tap while it waits. */
  cancel(now: number): boolean {
    if (this.s.k !== 'confirm' && this.s.k !== 'later') return false
    const { id, verb } = this.s.card
    this.s = { k: 'idle' }
    this.say(`cancelled ${GLYPH.mid} nothing ${verb === 'send' ? 'sent' : 'saved'}`, now)
    void this.act(id, true).catch(() => {})
    return true
  }

  /** Tap: confirm the card, or cancel while it waits. */
  tap(now: number): boolean {
    if (this.s.k === 'confirm') return this.confirm(now)
    if (this.s.k === 'later') return this.cancel(now)
    return false
  }

  /** Every frame: let a confirmed grab go once its grace time is over. */
  tick(now: number) {
    if (this.s.k !== 'later' || now < this.s.until) return
    const card = this.s.card
    this.s = { k: 'busy', card }
    void this.act(card.id).then(
      r => { this.s = { k: 'idle' }; this.say('error' in r ? `failed: ${r.error}` : `${GLYPH.star} ${r.line}`, now) },
      e => { this.s = { k: 'idle' }; this.say(`failed: ${String(e).slice(0, 60)}`, now) },
    )
  }

  private say(text: string, now: number) { this.toast = { text, until: now + TOAST_MS } }

  /** The HUD while a grab is under way: head-locked, like a card. */
  frame(now: number): HudItem[] {
    this.tick(now)
    if (this.toast && now >= this.toast.until) this.toast = null
    const items: HudItem[] = []
    const mid = (r: number, text: string) => items.push({ x: GAZE.x, y: rowY(r), text: truncate(hudSafe(text), CARD_W) })
    const s = this.s
    switch (s.k) {
      case 'idle':
        if (this.toast) mid(HINT_ROW, this.toast.text)
        return items
      case 'point':
        mid(0, 'grab')
        if (!this.extension) { mid(3, 'No browser extension connected.'); mid(4, 'Load extension/ in Chrome.') }
        else { mid(3, 'Look at an image on the laptop,'); mid(4, 'say where it goes, then release.') }
        mid(HINT_ROW, `${GLYPH.dot} listening...`)
        return items
      case 'hear':
        mid(0, 'grab'); mid(HINT_ROW, `${GLYPH.mid} hearing you...`)
        return items
      case 'plan':
        mid(0, 'grab'); mid(HINT_ROW, `${GLYPH.mid} working out where it goes...`)
        return items
      default: {
        const c = s.card
        mid(0, `grab ${GLYPH.mid} ${c.verb === 'send' ? 'send' : 'save'}`)
        mid(3, c.what)
        mid(4, `to ${c.where}`)
        const hint = s.k === 'confirm' ? `nod to ${c.verb} ${GLYPH.mid} swipe cancels ${GLYPH.mid} tap`
          : s.k === 'later' ? `${c.verb === 'send' ? 'sending' : 'saving'}... tap to cancel`
            : `${c.verb === 'send' ? 'sending' : 'saving'}...`
        mid(HINT_ROW, hint)
        return items
      }
    }
  }
}
