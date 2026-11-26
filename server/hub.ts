/**
 * Live halo sources on the dev server. Anything that is not a scripted mock
 * comes through here, and Jeff's answer goes back the same way:
 *
 *   POST /halo/ask      JSON { slot, from, text, choices?, meta?, waitSec? }
 *                       Puts an item in a halo slot and HOLDS the request until
 *                       Jeff acts on it on the glasses, then answers
 *                       { outcome: { do: 'send', text } | { do: 'approve' } | { do: 'skip' } }.
 *                       { outcome: null, why } on timeout, or when no tracker is
 *                       open. A script, a Claude Code hook (scripts/halo-hook.mjs)
 *                       or a job on the Spark can wait for a decision this way.
 *   POST /halo/outcome  tracker → server: what Jeff did with a live item.
 *   GET  /halo/items    tracker → server: live items still waiting, and which
 *                       slots have a live source (their mock items are left out).
 *
 * Sources: asks (above) and Discord (server/discord.ts, when its env vars are
 * set). Items go to trackers over the relay as { t: 'haloItem' } and are taken
 * back with { t: 'haloGone' }.
 *
 *   POST /halo/take     start a filming take on every open tracker (halo mode,
 *                       the demo-video script, from T0), e.g. from the Spark
 *                       right before it sends the agent its prompt. ?script=tour
 *                       picks another timeline.
 *   GET  /halo/hook.mjs the Claude Code hook script, so a remote machine (the
 *                       Spark) can fetch it: curl -o halo-hook.mjs http://<laptop>:4173/halo/hook.mjs
 *
 * /halo/ask and /halo/hook.mjs are open to the LAN, like /notify, so the Spark
 * can reach them. /halo/outcome and /halo/items answer the laptop only.
 *
 * HALO_LIVE_SLOTS=repo (comma-separated) marks slots as live from the start,
 * so their mock items never show. Without it a slot turns live on its first
 * live item.
 */
import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ExtItem, HaloItems, HaloPush, LinkState, Outcome } from '../src/shared/protocol.ts'
import { isLoopback } from './halo.ts'

export type OnOutcome = (o: Outcome) => void

const MAX_TEXT = 400
const MAX_WAIT_SEC = 590

export class HaloHub {
  private items = new Map<string, { item: ExtItem; onOutcome: OnOutcome; onGone?: (why: string) => void }>()
  /** Slot id → source name, for slots whose mocks a live source replaces. */
  readonly sources: Record<string, string> = {}
  /** Slots linked from the laptop panel (server/link.ts), so a reloaded tracker still knows. */
  readonly links: Record<string, LinkState> = {}
  private n = 0

  /** `push` sends to every tracker; `trackerCount` says how many are open. */
  constructor(
    private push: (m: HaloPush) => number,
    private trackerCount: () => number,
    private log: (msg: string) => void = () => {},
  ) {}

  get trackers(): number { return this.trackerCount() }

  /** Mark slots as filled by a live source (from HALO_LIVE_SLOTS). */
  markLive(list: string | undefined, slots: string[], source = 'ask') {
    for (const s of (list ?? '').split(',').map(x => x.trim()).filter(Boolean)) {
      if (slots.includes(s) && !this.sources[s]) this.sources[s] = source
    }
  }

  add(it: Omit<ExtItem, 'id'>, onOutcome: OnOutcome, onGone?: (why: string) => void): ExtItem {
    const item: ExtItem = { ...it, id: `x${++this.n}` }
    this.items.set(item.id, { item, onOutcome, onGone })
    this.push({ t: 'haloItem', item })
    this.log(`halo: ${item.source} → ${item.slot}: ${item.text.slice(0, 60)}`)
    return item
  }

  /** Jeff acted on a live item. False if it is gone (timed out, answered elsewhere). */
  outcome(id: string, o: Outcome): boolean {
    const e = this.items.get(id)
    if (!e) return false
    this.items.delete(id)
    e.onOutcome(o)
    return true
  }

  /** Take an item back (its source gave up). */
  remove(id: string, why: string) {
    const e = this.items.get(id)
    if (!e) return
    this.items.delete(id)
    this.push({ t: 'haloGone', id, why })
    e.onGone?.(why)
  }

  list(): HaloItems {
    return { items: [...this.items.values()].map(e => e.item), sources: { ...this.sources }, links: Object.values(this.links) }
  }
}

// ── HTTP ────────────────────────────────────────────────────────────────────

function readJson(req: IncomingMessage, max = 20_000): Promise<unknown> {
  return new Promise(resolve => {
    let body = ''
    req.on('data', (c: Buffer) => { if (body.length <= max) body += c.toString() })
    req.on('end', () => { try { resolve(body.length > max ? null : JSON.parse(body)) } catch { resolve(null) } })
    req.on('error', () => resolve(null))
  })
}

function reply(res: ServerResponse, code: number, body: unknown) {
  if (res.writableEnded) return
  res.statusCode = code
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** Validate an ask body. Exported for tests. */
export function parseAsk(raw: unknown, slots: string[]): { ask: Omit<ExtItem, 'id'>; waitSec: number } | { error: string } {
  if (!raw || typeof raw !== 'object') return { error: 'JSON body required' }
  const o = raw as Record<string, unknown>
  const slot = str(o.slot, 20)
  if (!slots.includes(slot)) return { error: `slot must be one of ${slots.join(', ')}` }
  const text = str(o.text, MAX_TEXT)
  if (!text) return { error: 'text is required' }
  const choices = Array.isArray(o.choices) ? o.choices.map(c => str(c, 40)).filter(Boolean).slice(0, 3) : undefined
  const waitSec = Math.min(MAX_WAIT_SEC, Math.max(1, Number(o.waitSec) || 300))
  return {
    ask: { slot, from: str(o.from, 40) || 'ask', text, meta: str(o.meta, 80) || undefined, choices: choices?.length ? choices : undefined, source: 'ask' },
    waitSec,
  }
}

export function askHandler(hub: HaloHub, slots: string[]) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') return reply(res, 405, { error: 'POST' })
    const p = parseAsk(await readJson(req), slots)
    if ('error' in p) return reply(res, 400, p)
    if (hub.trackers === 0) return reply(res, 503, { outcome: null, why: 'no tracker open' })
    let done = false
    const item = hub.add(p.ask, o => { done = true; clearTimeout(timer); reply(res, 200, { outcome: o }) })
    const timer = setTimeout(() => { if (!done) { done = true; hub.remove(item.id, 'timeout'); reply(res, 200, { outcome: null, why: 'timeout' }) } }, p.waitSec * 1000)
    // The asker gave up (Ctrl-C, its own timeout): take the item off the glasses.
    res.on('close', () => { if (!done) { done = true; clearTimeout(timer); hub.remove(item.id, 'asker left') } })
  }
}

export function outcomeHandler(hub: HaloHub) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') return reply(res, 405, { error: 'POST' })
    if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'laptop only' })
    const b = (await readJson(req)) as { id?: unknown; outcome?: Outcome } | null
    const o = b?.outcome
    const valid = o && (o.do === 'approve' || o.do === 'skip' || (o.do === 'send' && typeof o.text === 'string'))
    if (!b || typeof b.id !== 'string' || !valid) return reply(res, 400, { error: 'id and outcome are required' })
    reply(res, 200, { delivered: hub.outcome(b.id, o) })
  }
}

export function itemsHandler(hub: HaloHub) {
  return (req: IncomingMessage, res: ServerResponse) => {
    if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'laptop only' })
    reply(res, 200, hub.list())
  }
}

/** Serves scripts/halo-hook.mjs as it is in this checkout. */
export function hookFileHandler(path = new URL('../scripts/halo-hook.mjs', import.meta.url)) {
  return (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply(res, 405, { error: 'GET' })
    let body: string
    try { body = readFileSync(path, 'utf8') } catch { return reply(res, 404, { error: 'hook script missing' }) }
    res.statusCode = 200
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
    res.end(req.method === 'HEAD' ? undefined : body)
  }
}

/** POST /halo/take[?script=film]: restart the demo on the trackers, for filming takes. */
export function takeHandler(push: (m: HaloPush) => number) {
  return (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') return reply(res, 405, { error: 'POST' })
    const script = new URL(req.url ?? '/', 'http://halo').searchParams.get('script')?.slice(0, 20) || undefined
    const trackers = push({ t: 'haloTake', script })
    reply(res, trackers ? 200 : 503, { trackers })
  }
}
