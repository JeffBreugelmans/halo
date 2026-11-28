/**
 * Where halo items come from. Each slot has a source; for the hackathon build
 * all five are scripted mocks, so the demo runs without accounts. A real
 * source only has to push HaloItems into its slot: POST /notify with a `slot`
 * already does that (server/relay.ts), which is how a Claude Code hook, a
 * Discord bot or a CI job would plug in.
 *
 * A mock item carries its own `fallback` summary and drafts, used when the
 * server has no Claude key, so every card still has something to act on.
 */
import type { Outcome } from '../shared/protocol.ts'

export type { Outcome }

export type SlotKind = 'chat' | 'queue'
export type SlotPos = 'left' | 'right' | 'topLeft' | 'top' | 'topRight'

export interface SlotDef {
  id: string
  /** Short label for the icon and the edge arrow (a few characters). */
  label: string
  /** What this slot stands for, for Claude and the laptop panel. */
  role: string
  pos: SlotPos
  /** chat: Claude drafts replies, hold to talk. queue: approve or skip, one by one. */
  kind: SlotKind
  /**
   * The card header starts with the sender, not the label, because the sender
   * already names the slot: "JB Proxie · jeffxr.com", not "proxie · JB Proxie".
   */
  nameFirst?: boolean
}

export interface HaloItem {
  id: string
  slot: string
  from: string
  /** Full text of what needs attention. */
  text: string
  /** The app or place it came through (Telegram, jeffxr.com), after the sender on the card header. */
  via?: string
  at: number
  /** Offline stand-ins for Claude's answer. */
  fallback?: { summary: string; drafts: string[] }
  /** Queue items: one fact line under the text (date, place, match). */
  meta?: string
  /** Fixed answers from the source (an ask); shown instead of Claude's drafts. */
  choices?: string[]
  /** Set for items from a live source on the server: outcomes go back there. */
  live?: string
  /** Breaks through focus mode. Asks (Claude Code permission requests) always do. */
  urgent?: boolean
}


/** Two icons beside the laptop, three above it. */
export const SLOTS: SlotDef[] = [
  { id: 'chat', label: 'chats', role: 'his messages on the phone (Telegram today; any messaging app that forwards)', pos: 'left', kind: 'chat' },
  { id: 'web', label: 'proxie', role: 'JB Proxie, his chat agent on his website jeffxr.com: it answers visitors and asks him before it commits him to anything', pos: 'right', kind: 'chat', nameFirst: true },
  { id: 'repo', label: 'repos', role: 'a cloud coding agent working on a repository', pos: 'topLeft', kind: 'chat' },
  { id: 'spark', label: 'spark', role: 'a training job running on his DGX Spark', pos: 'top', kind: 'chat' },
  { id: 'events', label: 'events', role: 'Conference Confetti event suggestions to keep or skip', pos: 'topRight', kind: 'queue' },
]

type Script = Omit<HaloItem, 'id' | 'at'> & { afterMs: number }

/**
 * The demo timeline, from entering halo mode. N on the laptop skips ahead.
 * The event picks here and in FILM_SCRIPT are real ones Confetti Bot posted to
 * Jeff's Discord (Nov 2026), shortened to fit the card.
 */
export const SCRIPT: Script[] = [
  {
    afterMs: 4000, slot: 'chat', from: 'Philippe', via: 'Telegram',
    text: 'Are we still on for the demo dry run Thursday? I can do 3 or 5 pm.',
    fallback: { summary: 'Philippe asks if Thursday still works, 3 or 5 pm.', drafts: ['Yes, 3 pm works', '5 pm is better for me', 'Can we move it to Friday?'] },
  },
  {
    afterMs: 9000, slot: 'events', from: 'Conference Confetti',
    text: 'Factory Innovation Week Tokyo 2027, Wearable Expo. AR and wearable devices at Tokyo Big Sight.', meta: 'Feb 17-19, 2027 · Tokyo',
  },
  {
    afterMs: 9500, slot: 'events', from: 'Conference Confetti',
    text: 'AI EXPO KOREA 2027. Korea\'s AI exhibition at COEX, about 330 companies last year.', meta: 'Apr 14-16, 2027 · Seoul',
  },
  {
    afterMs: 10000, slot: 'events', from: 'Conference Confetti',
    text: 'FOSDEM 2027. Free open source developer event, no XR or glasses focus.', meta: 'Jan 30-31, 2027 · Brussels',
  },
  {
    afterMs: 16000, slot: 'repo', from: 'spatialG2 agent',
    text: 'Halo branch: 96 tests pass and the build is green. Should I open a pull request to main, or keep going on the away list first?',
    fallback: { summary: 'Tests pass. Open a PR now or finish the away list?', drafts: ['Open the PR', 'Finish the away list first', 'Run the smoke test, then open it'] },
  },
  {
    afterMs: 24000, slot: 'spark', from: 'DGX Spark',
    text: 'Fine-tune run 3 finished. Eval 71.2%, up 4.1 points. Start run 4 with learning rate 2e-5, about 3 hours?',
    fallback: { summary: 'Run 3 done, eval up 4.1 points. Start run 4?', drafts: ['Start run 4', 'Wait, send me the eval report', 'Stop here for today'] },
  },
  {
    afterMs: 33000, slot: 'web', from: 'JB Proxie', via: 'jeffxr.com',
    text: 'A visitor asks whether you take AR consulting for retail. My draft: Yes, Jeff does XR strategy and prototypes for retail. Want me to book a call?',
    fallback: { summary: 'Visitor asks about AR retail consulting. Bot has a draft.', drafts: ['Send the bot draft', 'Yes, and share my calendar link', 'Ask what their timeline is'] },
  },
]

/**
 * The demo video's staged timeline (docs/DEMO-SCRIPT.md). From R or G: the
 * launch splash, one chat item, a burst of three event picks, the proxie card
 * (revised by voice), a busy stretch in Blender (focus mode holds Sam's
 * message, the urgent Spark alert breaks through), the fine-tune result, and
 * Philippe's second message while he is away. The repo slot has nothing scripted:
 * it is linked to Claude Code on the Spark on camera at about 135 s, and the
 * live session fills it (asks at about 150, 175 and 200 s, set by the prompt
 * sent at T0).
 */
export const FILM_SCRIPT: Script[] = [
  {
    afterMs: 8000, slot: 'chat', from: 'Philippe', via: 'Telegram',
    text: 'Are we still on for the demo dry run Thursday? I can do 3 or 5 pm.',
    fallback: { summary: 'Philippe asks if Thursday still works, 3 or 5 pm.', drafts: ['Yes, 3 pm works', '5 pm is better for me', 'Can we move it to Friday?'] },
  },
  {
    afterMs: 40000, slot: 'events', from: 'Conference Confetti',
    text: 'Factory Innovation Week Tokyo 2027, Wearable Expo. AR and wearable devices at Tokyo Big Sight.', meta: 'Feb 17-19, 2027 · Tokyo',
  },
  {
    afterMs: 40600, slot: 'events', from: 'Conference Confetti',
    text: 'AI EXPO KOREA 2027. Korea\'s AI exhibition at COEX, about 330 companies last year.', meta: 'Apr 14-16, 2027 · Seoul',
  },
  {
    afterMs: 41200, slot: 'events', from: 'Conference Confetti',
    text: 'FOSDEM 2027. Free open source developer event, no XR or glasses focus.', meta: 'Jan 30-31, 2027 · Brussels',
  },
  {
    afterMs: 75000, slot: 'web', from: 'JB Proxie', via: 'jeffxr.com',
    text: 'A visitor asks whether you take AR consulting for retail. My draft: Yes, Jeff does XR strategy and prototypes for retail. Want me to book a call?',
    fallback: { summary: 'Visitor asks about AR retail consulting. Bot has a draft.', drafts: ['Send the bot draft', 'Yes, and share my calendar link', 'Ask what their timeline is'] },
  },
  {
    afterMs: 92000, slot: 'chat', from: 'Sam', via: 'Telegram',
    text: 'Sent you the renders for the booth, no rush, look when you have a minute.',
    fallback: { summary: 'Sam sent the booth renders, no rush.', drafts: ['Thanks, looking now', 'Will look tonight'] },
  },
  {
    afterMs: 98000, slot: 'spark', from: 'DGX Spark', urgent: true,
    text: 'Disk 96% full. Run 3 stops writing checkpoints in about 10 minutes. Delete the checkpoints from runs 1 and 2?',
    fallback: { summary: 'Spark disk 96% full. Delete old checkpoints?', drafts: ['Delete runs 1 and 2', 'Keep them, pause run 3'] },
  },
  {
    afterMs: 124000, slot: 'spark', from: 'DGX Spark',
    text: 'Fine-tune run 3 finished. Eval 71.2%, up 4.1 points. Start run 4 with learning rate 2e-5, about 3 hours?',
    fallback: { summary: 'Run 3 done, eval up 4.1 points. Start run 4?', drafts: ['Start run 4', 'Wait, send me the eval report', 'Stop here for today'] },
  },
  {
    afterMs: 215000, slot: 'chat', from: 'Philippe', via: 'Telegram',
    text: 'Great, see you Thursday at 3. Should I bring the second pair of glasses?',
    fallback: { summary: 'Philippe asks whether to bring the second glasses.', drafts: ['Yes please', 'No need, I have two'] },
  },
]

/** The film's busy stretch: modelling in Blender from 88 s to 108 s. */
export const FILM_FOCUS = [{ fromMs: 88_000, toMs: 108_000 }]

export interface DemoScript {
  id: string
  label: string
  items: Script[]
  /** Mock replies after an answer (followUp). Off when the script stages them itself. */
  followUps: boolean
  /**
   * Stretches (ms from T0) where the script plays "Jeff is busy on the
   * laptop" for focus mode, as if he were modelling in Blender. Real activity
   * comes from POST /halo/activity (npm run activity) or the tracker's B key.
   */
  focus?: { fromMs: number; toMs: number }[]
}

/** Selectable timelines; the first is the default. */
export const SCRIPTS: DemoScript[] = [
  { id: 'tour', label: 'quick tour (35 s)', items: SCRIPT, followUps: true },
  { id: 'film', label: 'demo video (4 min)', items: FILM_SCRIPT, followUps: false, focus: FILM_FOCUS },
]

export const scriptById = (id: string | undefined): DemoScript => SCRIPTS.find(s => s.id === id) ?? SCRIPTS[0]

const FOLLOW_PR = 'Opened the pull request. CI is green and one reviewer is assigned. Want me to watch it and fix review comments?'
const FOLLOW_PHILIPPE = 'Great, see you then. Should I bring the second pair of glasses?'

/**
 * Follow-ups a mock source sends after an outcome, to keep the demo alive.
 * Only once per thread: answering a follow-up sends nothing more (Nov 26: Philippe's
 * "second pair of glasses" came back after Jeff had answered it), and only
 * Philippe's chat gets one, not a live Telegram chat in the same slot.
 */
export function followUp(item: HaloItem, o: Outcome): (Omit<HaloItem, 'id' | 'at'> & { afterMs: number }) | null {
  if (item.text === FOLLOW_PR || item.text === FOLLOW_PHILIPPE) return null
  if (item.slot === 'repo' && o.do === 'send' && /pr|pull/i.test(o.text)) {
    return {
      afterMs: 12000, slot: 'repo', from: 'spatialG2 agent', text: FOLLOW_PR,
      fallback: { summary: 'PR open, CI green. Watch it and fix review comments?', drafts: ['Yes, watch it', 'No, I will review it myself'] },
    }
  }
  if (item.slot === 'chat' && item.from === 'Philippe' && o.do === 'send') {
    return {
      afterMs: 15000, slot: 'chat', from: 'Philippe', via: 'Telegram', text: FOLLOW_PHILIPPE,
      fallback: { summary: 'Philippe asks whether to bring the second glasses.', drafts: ['Yes please', 'No need, I have two'] },
    }
  }
  return null
}

/** Mock feed: plays a demo script on a clock and queues follow-ups. */
export class MockFeed {
  script: DemoScript = SCRIPTS[0]
  /** Slots with a live source: their scripted items are left out. */
  live = new Set<string>()
  private start = 0
  private next = 0
  private later: (HaloItem & { due: number })[] = []
  private n = 0

  private started = false

  restart(now: number) { this.start = now; this.next = 0; this.later = []; this.started = true }

  /** Inside one of the script's busy stretches. */
  working(now: number): boolean {
    const t = now - this.start
    return this.started && !!this.script.focus?.some(w => t >= w.fromMs && t < w.toMs)
  }

  /** Switch timelines; takes effect from the next restart. */
  use(id: string) { this.script = scriptById(id) }

  private get items() { return this.script.items }

  /** Items due by `now`. Wall-clock ms, so it survives frame-rate changes. */
  due(now: number): HaloItem[] {
    const out: HaloItem[] = []
    while (this.next < this.items.length && now - this.start >= this.items[this.next].afterMs) {
      const s = this.items[this.next++]
      if (!this.live.has(s.slot)) out.push(this.make(s, now))
    }
    for (const l of [...this.later]) if (now >= l.due) { out.push(l); this.later.splice(this.later.indexOf(l), 1) }
    return out
  }

  /** The next scripted item right away (N on the laptop). */
  skip(now: number): HaloItem | null {
    while (this.next < this.items.length && this.live.has(this.items[this.next].slot)) this.next++
    return this.next < this.items.length ? this.make(this.items[this.next++], now) : null
  }

  report(item: HaloItem, o: Outcome, now: number) {
    // Live items (Telegram, Discord, Claude Code) are not the script's to answer.
    if (item.live) return
    const f = this.script.followUps ? followUp(item, o) : null
    if (f) this.later.push({ ...this.make(f, now + f.afterMs), due: now + f.afterMs })
  }

  get remaining() { return this.items.length - this.next }

  private make(s: Omit<HaloItem, 'id' | 'at'> & { afterMs?: number }, at: number): HaloItem {
    const { afterMs: _ignored, ...rest } = s
    return { ...rest, id: `m${++this.n}`, at }
  }
}
