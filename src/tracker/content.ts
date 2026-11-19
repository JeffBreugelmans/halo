/**
 * What the world panels say. Each provider turns some state + the time into
 * a PanelContent; space.ts decides where and how it is drawn. No DOM and no
 * Date.now() inside, so all of it is testable.
 *
 *  clock  time, date, two other time zones, and a focus timer (tap to start/stop)
 *  inbox  notifications: a scripted demo feed plus anything POSTed to /notify
 *  notes  a "second screen": pasted text, word-wrapped and paged
 */
import { GLYPH, hudSafe, textWidth, truncate, wrapText } from '../shared/hud'

export interface PanelContent {
  /** One line, shown while the panel is not focused. */
  compact: string
  /** Header shown between rules when focused, e.g. "── notes 2/5 ──". */
  title: string
  /** Body lines when focused. Each must already fit the panel width. */
  body: string[]
  /** Label for the off-screen indicator ("inbox 2"). Omit for no indicator. */
  attention?: string
}

const two = (n: number) => String(n).padStart(2, '0')
const hm = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`
const hms = (d: Date) => `${hm(d)}:${two(d.getSeconds())}`

// ── Clock ───────────────────────────────────────────────────────────────────

export const ZONES: { label: string; tz: string }[] = [
  { label: 'New York', tz: 'America/New_York' },
  { label: 'Tokyo', tz: 'Asia/Tokyo' },
]

function zoneTime(d: Date, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(d)
  } catch {
    return '--:--'
  }
}

export class FocusTimer {
  /** ms epoch when the running timer ends, or null. */
  endsAt: number | null = null
  constructor(public lengthMin = 25) {}

  toggle(now: number) {
    this.endsAt = this.endsAt === null ? now + this.lengthMin * 60_000 : null
  }

  /** Remaining "mm:ss", "done" for a minute after it ends, else null. */
  label(now: number): string | null {
    if (this.endsAt === null) return null
    const left = this.endsAt - now
    if (left <= -60_000) { this.endsAt = null; return null }
    if (left <= 0) return 'done'
    const s = Math.ceil(left / 1000)
    return `${two(Math.floor(s / 60))}:${two(s % 60)}`
  }
}

export function clockContent(now: number, timer: FocusTimer): PanelContent {
  const d = new Date(now)
  const t = timer.label(now)
  const date = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  return {
    compact: t ? `${hm(d)}  ${GLYPH.dot} ${t}` : hm(d),
    title: hms(d),
    body: [
      date,
      ...ZONES.map(z => `${z.label}  ${zoneTime(d, z.tz)}`),
      t ? `focus  ${t}  (tap: stop)` : 'tap: 25 min focus',
    ],
    attention: t === 'done' ? 'timer done' : undefined,
  }
}

// ── Inbox ───────────────────────────────────────────────────────────────────

export interface Message { from: string; text: string; at: number }

/** Plausible desk notifications for filming without wiring up real sources. */
export const DEMO_FEED: Omit<Message, 'at'>[] = [
  { from: 'CI', text: 'main: build passed in 2m 14s' },
  { from: 'Sam', text: 'lunch at 12:30?' },
  { from: 'Calendar', text: 'design review in 10 min' },
  { from: 'GitHub', text: 'PR #42 approved' },
  { from: 'Mum', text: 'call me when you can' },
  { from: 'Deploy', text: 'staging is live' },
]

export class Inbox {
  messages: Message[] = []
  unread = 0
  /** Index of the first message shown when expanded (0 = newest). */
  scroll = 0
  private demoNext = 0

  /** Text is flattened to one line (hudSafe): /notify bodies are often multi-line. */
  push(m: Message) {
    const text = hudSafe(m.text)
    if (!text) return
    this.messages.unshift({ from: hudSafe(m.from) || 'notify', text, at: m.at })
    if (this.messages.length > 50) this.messages.pop()
    this.unread++
    this.scroll = 0
  }

  pushDemo(now: number) {
    this.push({ ...DEMO_FEED[this.demoNext++ % DEMO_FEED.length], at: now })
  }

  markRead() { this.unread = 0 }

  scrollBy(n: number) {
    this.scroll = Math.max(0, Math.min(Math.max(0, this.messages.length - 1), this.scroll + n))
  }

  content(now: number, widthPx: number, rows: number): PanelContent {
    const ago = (at: number) => {
      const s = Math.max(0, Math.round((now - at) / 1000))
      return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`
    }
    const shown = this.messages.slice(this.scroll, this.scroll + rows)
    const body = shown.length
      ? shown.map(m => truncate(`${m.from}: ${m.text}  ${ago(m.at)}`, widthPx))
      : ['no messages']
    const n = this.unread
    return {
      compact: n ? `${GLYPH.dot} inbox ${n}` : 'inbox',
      title: n ? `inbox ${n} new` : this.scroll ? `inbox ${this.scroll + 1}-${this.scroll + shown.length}` : 'inbox',
      body,
      attention: n ? `inbox ${n}` : undefined,
    }
  }
}

// ── Notes ("second screen") ─────────────────────────────────────────────────

export class Notes {
  page = 0
  private cache = { text: '', width: 0, lines: [] as string[] }

  constructor(public text = '') {}

  lines(widthPx: number): string[] {
    if (this.cache.text !== this.text || this.cache.width !== widthPx)
      this.cache = { text: this.text, width: widthPx, lines: wrapText(this.text, widthPx) }
    return this.cache.lines
  }

  pages(widthPx: number, rows: number): number {
    return Math.max(1, Math.ceil(this.lines(widthPx).length / rows))
  }

  turn(n: number, widthPx: number, rows: number) {
    this.page = Math.max(0, Math.min(this.pages(widthPx, rows) - 1, this.page + n))
  }

  content(widthPx: number, rows: number): PanelContent {
    const all = this.lines(widthPx)
    const pages = this.pages(widthPx, rows)
    this.page = Math.min(this.page, pages - 1)
    const body = all.slice(this.page * rows, (this.page + 1) * rows)
    const first = all.find(l => l.trim()) ?? ''
    return {
      compact: first ? truncate(`notes  ${first}`, Math.min(widthPx, 220)) : 'notes',
      title: pages > 1 ? `notes ${this.page + 1}/${pages}` : 'notes',
      body: body.length && body.some(l => l.trim()) ? body : ['(paste notes on the laptop)'],
    }
  }
}

export const DEMO_NOTES = `spatialG2

Head pose comes from the laptop webcam, not the glasses. The G2 IMU has no yaw, so the camera supplies the heading.

These panels hang in the room beside the monitor. Turn your head and they stay put.

Look at a panel to open it. Swipe to scroll, tap to act.

Everything is drawn as text: rows of 27 px, spaces of 5 px.`

/** Width of the widest line, for layout. */
export const maxWidth = (lines: string[]) => lines.reduce((w, l) => Math.max(w, textWidth(l)), 0)
