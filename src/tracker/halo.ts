/**
 * Halo: a taskbar in the room around the laptop. Five icons hang beside and
 * above the monitor, one per thing that may need Jeff (see haloSources.ts).
 *
 * - Collapsed, an icon is one world-locked line: "· repo" when idle,
 *   "● repo 2" when two items wait.
 * - Point your face at an icon for a moment and its card opens. The card is
 *   head-locked (centred on the display) so it stays still while you read and
 *   nod; it stays open while that icon is roughly ahead (a generous box, see
 *   KEEP_X/KEEP_Y) and closes RELEASE_MS after you look away, for example back
 *   at the laptop screen.
 * - An item nobody has opened yet puts an edge arrow on the HUD that points
 *   at its icon: "< chat", "^ repo", "site >".
 *
 * Two kinds of card:
 *  chat   Claude's one-line summary, then up to three replies Claude drafted
 *         and "dismiss". Swipe moves the ◆, tap does it, nod does it, shake
 *         dismisses. Hold to talk: what you say goes to Claude with the item,
 *         and Claude's first new draft carries out what you said.
 *  queue  one suggestion at a time with a fact line, then "keep" and "skip".
 *         Swipe moves, tap chooses, nod keeps, shake skips.
 *
 * Pure apart from its own state: time, pose and Claude are passed in, so the
 * tests drive it with a fake clock and a fake assistant.
 */
import { GLYPH, ROWS, SCREEN_W, hudSafe, rowY, textWidth, truncate, wrapText, type HudItem } from '../shared/hud'
import type { Pose, Vec3 } from '../shared/math'
import type { AssistRequest, AssistResult } from '../shared/protocol'
import { projectToHud, screenPoint, type HudModel, type ScreenSetup } from './geometry'
import { SLOTS, type HaloItem, type MockFeed, type Outcome, type SlotDef } from './haloSources'
import { FocusTracker, GAZE, indicator } from './space'

export type AssistFn = (r: AssistRequest) => Promise<AssistResult | { offline: true } | { error: string }>

/** Box around the gaze point (HUD px) that an icon must enter to open. */
const HIT_X = 70, HIT_Y = 40
/** While a card is open, its icon may wander this far from the gaze point. */
export const KEEP_X = 330, KEEP_Y = 260
export const DWELL_MS = 250
export const RELEASE_MS = 700
/** An item counts as seen once its card has been open this long. */
export const SEEN_MS = 600
/** Gestures only count once the card has been open this long (no accidental yes). */
export const GESTURE_AFTER_MS = 600
const TOAST_MS = 2500
const TALK_MAX_MS = 15000

/** Card text width and rows. Row ROWS-1 is the status row. */
const CARD_W = 540
const LEFT = (SCREEN_W - CARD_W) / 2
const HINT_ROW = ROWS - 2

export interface Brief {
  summary: string
  say: string
  drafts: string[]
  /** A request to Claude is in flight. */
  busy: boolean
  /** Where the current answer came from. */
  by: 'claude' | 'offline' | 'none'
  error?: string
}

interface ItemState {
  item: HaloItem
  brief: Brief
  history: { who: 'you' | 'claude'; text: string }[]
  /** Last thing Jeff said about it, for the card. */
  lastYou?: string
  /** Items with fixed choices: what his last words picked (a choice, or his own words). */
  picked?: string
}

export interface SlotView {
  def: SlotDef
  anchor: Vec3
  pending: number
  unseen: number
}

export interface HaloLog { at: number; slot: string; text: string }

export class Halo {
  readonly focus = new FocusTracker(DWELL_MS, RELEASE_MS)
  /** Pending items per slot, oldest first. */
  private queue = new Map<string, ItemState[]>()
  private seen = new Set<string>()
  /** Selected option on the open card. */
  private sel = 0
  private selFor: string | null = null
  private talking: { id: string; since: number } | null = null
  private transcribing: string | null = null
  private transcribingSince = 0
  private toast: { text: string; until: number } | null = null
  /** What happened, newest first, for the laptop panel. */
  readonly log: HaloLog[] = []
  /** Where each slot's icon hangs, set by layout(). */
  private anchors = new Map<string, Vec3>()
  /** The item whose card was open most recently, so typed or late speech still lands on it. */
  private lastOpen: { id: string; at: number } | null = null

  /** Called when Jeff resolves an item, so a live source hears back. */
  onResolve: ((item: HaloItem, o: Outcome) => void) | null = null

  constructor(private assist: AssistFn, public feed: MockFeed | null = null, readonly slots: SlotDef[] = SLOTS) {
    for (const s of slots) this.queue.set(s.id, [])
  }

  /** Empty every slot and restart the mock timeline. */
  reset(now: number) {
    for (const q of this.queue.values()) q.length = 0
    this.seen.clear()
    this.log.length = 0
    this.talking = this.transcribing = this.toast = this.lastOpen = null
    this.focus.update(null, now)
    this.feed?.restart(now)
  }

  // ── Layout ────────────────────────────────────────────────────────────────

  /** Icon anchors: one each side at mid height, three above the top edge. */
  layout(s: ScreenSetup, gapCm: number) {
    const tl = screenPoint(s, 0, 0), br = screenPoint(s, s.pxW, s.pxH)
    const midY = (tl[1] + br[1]) / 2, topY = tl[1] + gapCm * 0.6
    const w = br[0] - tl[0]
    const at: Record<SlotDef['pos'], Vec3> = {
      left: [tl[0] - gapCm, midY, 0],
      right: [br[0] + gapCm, midY, 0],
      topLeft: [-w * 0.33, topY, 0],
      top: [0, topY + gapCm * 0.3, 0],
      topRight: [w * 0.33, topY, 0],
    }
    for (const d of this.slots) this.anchors.set(d.id, at[d.pos])
  }

  anchor(id: string): Vec3 { return this.anchors.get(id) ?? [0, 0, 0] }

  // ── Items ─────────────────────────────────────────────────────────────────

  /** A new item for a slot (mock feed or /notify). Chat items get a Claude brief right away. */
  add(item: HaloItem) {
    const q = this.queue.get(item.slot)
    if (!q || this.find(item.id)) return
    const st: ItemState = { item, history: [], brief: { summary: '', say: '', drafts: [], busy: false, by: 'none' } }
    q.push(st)
    this.note(item.at, item.slot, `${item.from}: ${item.text}`)
    if (this.kind(item.slot) === 'chat') void this.ask(st, 'brief')
  }

  /**
   * A live source now fills this slot: stop its mock items and drop the ones
   * still queued, so a real agent never sits behind a scripted one.
   */
  goLive(slot: string) {
    this.feed?.live.add(slot)
    const q = this.queue.get(slot)
    if (!q) return
    for (let i = q.length - 1; i >= 0; i--) {
      if (q[i].item.live) continue
      const id = q[i].item.id
      this.seen.delete(id)
      if (this.talking?.id === id) this.talking = null
      if (this.transcribing === id) this.transcribing = null
      q.splice(i, 1)
    }
  }

  /** Take an item off (its source gave up or it was answered elsewhere). */
  remove(id: string, now: number, why = ''): boolean {
    for (const [slot, q] of this.queue) {
      const i = q.findIndex(s => s.item.id === id)
      if (i < 0) continue
      const [st] = q.splice(i, 1)
      this.seen.delete(id)
      if (this.talking?.id === id) this.talking = null
      if (this.transcribing === id) this.transcribing = null
      if (this.focus.focused === slot && i === 0) this.toast = { text: why ? `gone: ${why}` : 'gone', until: now + TOAST_MS }
      this.note(now, slot, `gone${why ? ` (${why})` : ''}: ${st.item.from}`)
      return true
    }
    return false
  }

  /** Feed the mock source's due items in (call once per frame). */
  tick(now: number) {
    if (this.feed) for (const it of this.feed.due(now)) this.add(it)
    if (this.talking && now - this.talking.since > TALK_MAX_MS) this.talkEnd()
    // No transcript within a while of the hold starting: stop waiting for one.
    if (this.transcribing && now - this.transcribingSince > TALK_MAX_MS + 15000) this.transcribing = null
    if (this.toast && now > this.toast.until) this.toast = null
  }

  views(): SlotView[] {
    return this.slots.map(def => {
      const q = this.queue.get(def.id) ?? []
      return { def, anchor: this.anchor(def.id), pending: q.length, unseen: q.filter(s => !this.seen.has(s.item.id)).length }
    })
  }

  /** The item on the open card, if any. */
  current(): ItemState | null {
    const id = this.focus.focused
    return id ? this.queue.get(id)?.[0] ?? null : null
  }

  get open(): SlotDef | null {
    return this.slots.find(s => s.id === this.focus.focused) ?? null
  }

  get isTalking() { return this.talking !== null }

  /** Hold-to-talk is possible: a chat card with an item is open. */
  get canTalk() { return this.open?.kind === 'chat' && this.current() !== null }

  private kind(slot: string) { return this.slots.find(s => s.id === slot)?.kind ?? 'chat' }

  // ── Options on the open card ──────────────────────────────────────────────

  /** Option labels and what each does, for the open card. */
  options(): { label: string; outcome: Outcome }[] {
    const st = this.current(), def = this.open
    if (!st || !def) return []
    if (def.kind === 'queue') return [{ label: 'keep', outcome: { do: 'approve' } }, { label: 'skip', outcome: { do: 'skip' } }]
    const send = (d: string) => ({ label: d, outcome: { do: 'send', text: d } as Outcome })
    const dismiss = { label: 'dismiss', outcome: { do: 'skip' } as Outcome }
    const choices = st.item.choices
    if (choices?.length) {
      // The source's own answers; what he said goes first (it may be one of them).
      const list = st.picked ? [st.picked, ...choices.filter(c => c !== st.picked)] : choices
      return [...list.map(send), dismiss]
    }
    const drafts = st.brief.drafts.length ? st.brief.drafts : st.item.fallback?.drafts ?? []
    return [...drafts.map(send), dismiss]
  }

  selected(): number {
    const st = this.current()
    if (!st || this.selFor !== st.item.id) { this.sel = 0; this.selFor = st?.item.id ?? null }
    return Math.min(this.sel, Math.max(0, this.options().length - 1))
  }

  /** Swipe: move the ◆. Returns false when no card is open. */
  move(dir: 1 | -1): boolean {
    const n = this.options().length
    if (!n) return false
    this.sel = (this.selected() + dir + n) % n
    return true
  }

  /** Tap: do the selected option. */
  tap(now: number): boolean {
    const o = this.options()[this.selected()]
    if (!o) return false
    this.resolve(o.outcome, now)
    return true
  }

  /**
   * Nod (yes) / shake (no) on the open card, once it has been open a moment.
   * `force` skips that wait (the laptop's Y / X keys).
   */
  gesture(g: 'nod' | 'shake', now: number, force = false): boolean {
    if (!this.current() || this.talking) return false
    if (!force && this.focus.heldFor(now) < GESTURE_AFTER_MS) return false
    const opts = this.options()
    if (g === 'shake') this.resolve({ do: 'skip' }, now)
    else this.resolve(opts[this.selected()].outcome.do === 'skip' ? opts[0].outcome : opts[this.selected()].outcome, now)
    return true
  }

  private resolve(o: Outcome, now: number) {
    const def = this.open, q = def && this.queue.get(def.id)
    const st = q?.shift()
    if (!def || !st) return
    this.seen.delete(st.item.id)
    this.sel = 0
    this.selFor = null
    const what = o.do === 'send' ? `sent "${o.text}"` : o.do === 'approve' ? 'kept' : def.kind === 'queue' ? 'skipped' : 'dismissed'
    this.toast = { text: o.do === 'send' ? `sent to ${st.item.from}` : `${what}: ${firstWords(st.item.text)}`, until: now + TOAST_MS }
    this.note(now, def.id, `${what} (${st.item.from})`)
    this.feed?.report(st.item, o, now)
    this.onResolve?.(st.item, o)
  }

  // ── Talking to Claude ─────────────────────────────────────────────────────

  /** Hold started on a chat card. True if the mic should open. */
  talkStart(now: number): boolean {
    const st = this.current()
    if (!st || !this.canTalk) return false
    this.talking = { id: st.item.id, since: now }
    return true
  }

  /** Hold released. True if the mic was open (so a transcript is coming). */
  talkEnd(): boolean {
    if (!this.talking) return false
    this.transcribing = this.talking.id
    this.transcribingSince = this.talking.since
    this.talking = null
    return true
  }

  /** What Jeff said, or that speech-to-text failed. Applies to the item the talk began on. */
  async speech(text: string | null, now: number, error?: string): Promise<void> {
    const recent = this.lastOpen && now - this.lastOpen.at < 60_000 ? this.lastOpen.id : null
    const id = this.transcribing ?? this.current()?.item.id ?? recent
    this.transcribing = null
    const st = id ? this.find(id) : null
    if (!st) return
    const said = hudSafe(text ?? '')
    if (!said) {
      this.toast = { text: error ? `no speech: ${error}` : "didn't catch that", until: now + TOAST_MS }
      return
    }
    st.lastYou = said
    st.history.push({ who: 'you', text: said })
    await this.ask(st, 'talk', said)
  }

  private find(id: string): ItemState | null {
    for (const q of this.queue.values()) for (const s of q) if (s.item.id === id) return s
    return null
  }

  private async ask(st: ItemState, kind: 'brief' | 'talk', utterance?: string) {
    const def = this.slots.find(s => s.id === st.item.slot)
    st.brief.busy = true
    const r = await this.assist({
      kind, slot: def?.label ?? st.item.slot, role: def?.role ?? '', from: st.item.from,
      text: st.item.text, history: kind === 'talk' ? st.history.slice(0, -1) : st.history, utterance,
      choices: st.item.choices,
    }).catch(e => ({ error: String(e) }))
    st.brief.busy = false
    const choices = st.item.choices
    if (kind === 'talk' && utterance && choices?.length) {
      const first = 'summary' in r ? r.drafts[0] : undefined
      st.picked = matchChoice(first ?? utterance, choices) ?? matchChoice(utterance, choices) ?? first ?? utterance
    }
    if ('summary' in r) {
      st.brief = { ...r, busy: false, by: 'claude' }
      if (r.say) st.history.push({ who: 'claude', text: r.say })
      if (kind === 'talk') { this.sel = 0; this.selFor = st.item.id }
      return
    }
    // Offline or failed: the mock's own summary, and what he said becomes the first draft.
    const fb = st.item.fallback
    const drafts = fb?.drafts ?? []
    st.brief = {
      summary: st.brief.summary || fb?.summary || st.item.text,
      say: '',
      drafts: utterance ? [utterance, ...drafts.filter(d => d !== utterance)].slice(0, 3) : st.brief.drafts.length ? st.brief.drafts : drafts,
      busy: false,
      by: 'offline',
      error: 'error' in r ? r.error : undefined,
    }
    if (kind === 'talk') { this.sel = 0; this.selFor = st.item.id }
  }

  private note(at: number, slot: string, text: string) {
    this.log.unshift({ at, slot, text })
    if (this.log.length > 40) this.log.pop()
  }

  // ── Frame ─────────────────────────────────────────────────────────────────

  /**
   * One HUD frame. Updates focus first, so an opening card shows on the same
   * frame. Without a face, the away list.
   */
  frame(pose: Pose | null, hud: HudModel, now: number): HudItem[] {
    this.tick(now)
    if (!pose) { this.focus.update(null, now); return this.awayList() }

    const icons = this.slots.map(def => ({ def, at: projectToHud(pose, hud, this.anchor(def.id)) }))
    const near = (at: { x: number; y: number } | null, bx: number, by: number) =>
      !!at && Math.abs(at.x - GAZE.x) <= bx && Math.abs(at.y - GAZE.y) <= by
    const hits = icons.filter(i => near(i.at, HIT_X, HIT_Y))
    const dist = (i: (typeof icons)[number]) => Math.hypot(i.at!.x - GAZE.x, i.at!.y - GAZE.y)
    let hit: string | null = hits.length ? hits.reduce((a, b) => (dist(b) < dist(a) ? b : a)).def.id : null
    const open = this.focus.focused
    if (open && (hit === null || hit === open)) {
      const mine = icons.find(i => i.def.id === open)!
      hit = near(mine.at, KEEP_X, KEEP_Y) ? open : null
    }
    // Keep the card open while talking or waiting for the transcript.
    if (open && (this.talking || this.transcribing) && hit !== open) hit = open
    const focused = this.focus.update(hit, now)
    const st = this.current()
    if (st) this.lastOpen = { id: st.item.id, at: now }
    if (st && this.focus.heldFor(now) >= SEEN_MS) this.seen.add(st.item.id)
    if (focused) return this.card()

    const items: HudItem[] = []
    for (const { def, at } of icons) {
      if (!at) continue
      const n = this.queue.get(def.id)?.length ?? 0
      items.push({ x: at.x, y: at.y, text: n ? `${GLYPH.dot} ${def.label} ${n}` : `${GLYPH.mid} ${def.label}`, clip: true })
    }
    for (const v of this.views()) {
      if (!v.unseen) continue
      const it = indicator(pose, hud, v.anchor, v.def.label)
      if (it) items.push(it)
    }
    if (this.toast) items.push({ x: GAZE.x, y: rowY(HINT_ROW), text: truncate(this.toast.text, CARD_W) })
    return items
  }

  /** The open card, head-locked: rows 0..HINT_ROW. */
  card(): HudItem[] {
    const def = this.open
    if (!def) return []
    const q = this.queue.get(def.id) ?? []
    const st = q[0]
    const items: HudItem[] = []
    const line = (r: number, text: string, x = LEFT) => items.push({ x, y: rowY(r), text: truncate(text, CARD_W - (x - LEFT)), align: 'left' })
    const more = q.length > 1 ? `  1/${q.length}` : ''
    const header = st ? `${def.label} ${GLYPH.mid} ${hudSafe(st.item.from)}${more}` : def.label
    items.push({ x: GAZE.x, y: rowY(0), text: truncate(header, CARD_W) })

    if (!st) {
      line(2, 'Nothing waiting.')
      const last = this.log.find(l => l.slot === def.id)
      if (last) line(3, `last: ${hudSafe(last.text)}`)
      items.push({ x: GAZE.x, y: rowY(HINT_ROW), text: this.toast ? truncate(this.toast.text, CARD_W) : 'look away to close' })
      return items
    }

    const opts = this.options()
    const sel = this.selected()
    let r = 1
    if (def.kind === 'queue') {
      for (const l of wrapText(hudSafe(st.item.text), CARD_W).slice(0, 3)) line(r++, l)
      if (st.item.meta) line(r++, hudSafe(st.item.meta))
      r = Math.max(r, 5) + 1
    } else {
      const b = st.brief
      // While Claude reads it, the item's own words (and "thinking" below).
      const summary = b.summary || (b.busy ? st.item.text : st.item.fallback?.summary ?? st.item.text)
      for (const l of wrapText(hudSafe(summary), CARD_W).slice(0, 2)) line(r++, l)
      r = 3
      if (this.talking) line(r, `${GLYPH.dot} listening... release to send`)
      else if (this.transcribing === st.item.id) line(r, `${GLYPH.mid} hearing you...`)
      else if (b.busy) line(r, `${GLYPH.mid} Claude is thinking...`)
      else if (b.say) line(r, `Claude: ${hudSafe(b.say)}`)
      else if (st.lastYou) line(r, `you: ${st.lastYou}`)
      r = 4
    }
    // Options: as many as fit above the hint row, the selected one always shown.
    const room = HINT_ROW - r
    const first = Math.max(0, Math.min(sel - room + 1, opts.length - room))
    opts.slice(first, first + room).forEach((o, i) => {
      const mark = first + i === sel ? GLYPH.diamond : GLYPH.bullet
      line(r + i, `${mark} ${hudSafe(o.label)}`)
    })

    const hint = this.toast ? this.toast.text
      : def.kind === 'queue' ? 'tap choose · swipe move · nod keep · shake skip'
        : 'tap send · swipe next · hold to talk · nod yes'
    items.push({ x: GAZE.x, y: rowY(HINT_ROW), text: truncate(hint, CARD_W) })
    return items
  }

  /** No face: what waits, one line per slot, so a glance from across the room still works. */
  awayList(): HudItem[] {
    const views = this.views().filter(v => v.pending)
    const items: HudItem[] = [{ x: GAZE.x, y: rowY(0), text: views.length ? `away ${GLYPH.mid} ${views.reduce((n, v) => n + v.pending, 0)} waiting` : 'away · nothing waiting' }]
    views.slice(0, HINT_ROW - 1).forEach((v, i) => {
      const it = this.queue.get(v.def.id)![0].item
      items.push({ x: LEFT, y: rowY(i + 2), text: truncate(`${GLYPH.dot} ${v.def.label}  ${hudSafe(`${it.from}: ${it.text}`)}`, CARD_W), align: 'left' })
    })
    return items
  }

  /** Laptop-side summary per slot, for the wall preview and the side panel. */
  describe(): { id: string; label: string; pending: number; unseen: number; top: string }[] {
    return this.views().map(v => {
      const st = this.queue.get(v.def.id)?.[0]
      return { id: v.def.id, label: v.def.label, pending: v.pending, unseen: v.unseen, top: st ? `${st.item.from}: ${st.item.text}` : '' }
    })
  }

  /** Width check used by the tests: every card line fits the display. */
  static fits(items: HudItem[]): boolean {
    return items.every(i => (i.align === 'left' ? i.x + textWidth(i.text) : i.x + textWidth(i.text) / 2) <= SCREEN_W)
  }
}

/**
 * Which fixed choice some words pick: an exact match ignoring case, or the one
 * choice named as a whole word ("yes, allow it" → Allow). Null when none or
 * several are named.
 */
export function matchChoice(words: string, choices: string[]): string | null {
  const w = words.trim().toLowerCase()
  const exact = choices.find(c => c.toLowerCase() === w)
  if (exact) return exact
  const named = choices.filter(c => new RegExp(`\\b${c.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(w))
  return named.length === 1 ? named[0] : null
}

function firstWords(text: string, n = 4): string {
  const w = hudSafe(text).split(' ')
  return w.slice(0, n).join(' ') + (w.length > n ? '...' : '')
}
