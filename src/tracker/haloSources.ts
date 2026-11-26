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
}

export interface HaloItem {
  id: string
  slot: string
  from: string
  /** Full text of what needs attention. */
  text: string
  at: number
  /** Offline stand-ins for Claude's answer. */
  fallback?: { summary: string; drafts: string[] }
  /** Queue items: one fact line under the text (date, place, match). */
  meta?: string
  /** Fixed answers from the source (an ask); shown instead of Claude's drafts. */
  choices?: string[]
  /** Set for items from a live source on the server: outcomes go back there. */
  live?: string
}


/** Two icons beside the laptop, three above it. */
export const SLOTS: SlotDef[] = [
  { id: 'chat', label: 'chat', role: 'a chat on the phone', pos: 'left', kind: 'chat' },
  { id: 'web', label: 'site', role: 'the visitor chat on his website, run by a bot he supervises', pos: 'right', kind: 'chat' },
  { id: 'repo', label: 'repo', role: 'a cloud coding agent working on a repository', pos: 'topLeft', kind: 'chat' },
  { id: 'spark', label: 'spark', role: 'a training job running on his DGX Spark', pos: 'top', kind: 'chat' },
  { id: 'events', label: 'events', role: 'Conference Confetti event suggestions to keep or skip', pos: 'topRight', kind: 'queue' },
]

type Script = Omit<HaloItem, 'id' | 'at'> & { afterMs: number }

/** The demo timeline, from entering halo mode. N on the laptop skips ahead. */
export const SCRIPT: Script[] = [
  {
    afterMs: 4000, slot: 'chat', from: 'Maya',
    text: 'Are we still on for the demo dry run Thursday? I can do 3 or 5 pm.',
    fallback: { summary: 'Maya asks if Thursday still works, 3 or 5 pm.', drafts: ['Yes, 3 pm works', '5 pm is better for me', 'Can we move it to Friday?'] },
  },
  {
    afterMs: 9000, slot: 'events', from: 'Conference Confetti',
    text: 'AWE EU 2027 in Amsterdam. XR builders and buyers, strong demo floor.', meta: 'Jun 9-11 · Amsterdam · match 92%',
  },
  {
    afterMs: 9500, slot: 'events', from: 'Conference Confetti',
    text: 'Sonar+D Barcelona. Music tech and creative AI track.', meta: 'Jun 17-19 · Barcelona · match 71%',
  },
  {
    afterMs: 10000, slot: 'events', from: 'Festival Confetti',
    text: 'Lowlands. Big crowd, little tech programme.', meta: 'Aug 20-22 · Biddinghuizen · match 38%',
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
    afterMs: 33000, slot: 'web', from: 'jeffxr.com bot',
    text: 'A visitor asks whether you take AR consulting for retail. My draft: Yes, Jeff does XR strategy and prototypes for retail. Want me to book a call?',
    fallback: { summary: 'Visitor asks about AR retail consulting. Bot has a draft.', drafts: ['Send the bot draft', 'Yes, and share my calendar link', 'Ask what their timeline is'] },
  },
]

/** Follow-ups a mock source sends after an outcome, to keep the demo alive. */
export function followUp(item: HaloItem, o: Outcome): (Omit<HaloItem, 'id' | 'at'> & { afterMs: number }) | null {
  if (item.slot === 'repo' && o.do === 'send' && /pr|pull/i.test(o.text)) {
    return {
      afterMs: 12000, slot: 'repo', from: 'spatialG2 agent',
      text: 'Opened the pull request. CI is green and one reviewer is assigned. Want me to watch it and fix review comments?',
      fallback: { summary: 'PR open, CI green. Watch it and fix review comments?', drafts: ['Yes, watch it', 'No, I will review it myself'] },
    }
  }
  if (item.slot === 'chat' && o.do === 'send') {
    return {
      afterMs: 15000, slot: 'chat', from: 'Maya',
      text: 'Great, see you then. Should I bring the second pair of glasses?',
      fallback: { summary: 'Maya asks if she should bring the second glasses.', drafts: ['Yes please', 'No need, I have two'] },
    }
  }
  return null
}

/** Mock feed: plays SCRIPT on a clock and queues follow-ups. */
export class MockFeed {
  /** Slots with a live source: their scripted items are left out. */
  live = new Set<string>()
  private start = 0
  private next = 0
  private later: (HaloItem & { due: number })[] = []
  private n = 0

  restart(now: number) { this.start = now; this.next = 0; this.later = [] }

  /** Items due by `now`. Wall-clock ms, so it survives frame-rate changes. */
  due(now: number): HaloItem[] {
    const out: HaloItem[] = []
    while (this.next < SCRIPT.length && now - this.start >= SCRIPT[this.next].afterMs) {
      const s = SCRIPT[this.next++]
      if (!this.live.has(s.slot)) out.push(this.make(s, now))
    }
    for (const l of [...this.later]) if (now >= l.due) { out.push(l); this.later.splice(this.later.indexOf(l), 1) }
    return out
  }

  /** The next scripted item right away (N on the laptop). */
  skip(now: number): HaloItem | null {
    while (this.next < SCRIPT.length && this.live.has(SCRIPT[this.next].slot)) this.next++
    return this.next < SCRIPT.length ? this.make(SCRIPT[this.next++], now) : null
  }

  report(item: HaloItem, o: Outcome, now: number) {
    const f = followUp(item, o)
    if (f) this.later.push({ ...this.make(f, now + f.afterMs), due: now + f.afterMs })
  }

  get remaining() { return SCRIPT.length - this.next }

  private make(s: Omit<HaloItem, 'id' | 'at'> & { afterMs?: number }, at: number): HaloItem {
    const { afterMs: _ignored, ...rest } = s
    return { ...rest, id: `m${++this.n}`, at }
  }
}
