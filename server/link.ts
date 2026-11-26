/**
 * Linking a halo slot to a backend, from the laptop's side panel, and the
 * activity pings behind focus mode.
 *
 *   POST /halo/link      { slot, source }  laptop only. source is one of
 *                        telegram, claude-code, discord, webhook, demo.
 *                        Answers a LinkState and pushes { t: 'haloLink' } so the
 *                        icon on the HUD lights up once the backend is there.
 *   POST /halo/activity  "Jeff is busy on the laptop" (focus mode holds
 *                        non-urgent items until he pauses). ?focus=on|off
 *                        switches focus mode. Open to the LAN like /notify, so a
 *                        Blender add-on or a key logger-free script can ping it.
 *
 * Linking never carries a key. Bot tokens stay in .env.local on the laptop;
 * a link only says which running source fills which slot, and says what is
 * missing when the token is not there.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { LINK_SOURCES, type HaloPush, type LinkSource, type LinkState } from '../src/shared/protocol.ts'
import { isLoopback } from './halo.ts'
import type { HaloHub } from './hub.ts'

/** What a running bot source tells the link panel. */
export interface BotStatus { name: string; error: string; slot: string; retarget(slot: string): void }

export interface LinkDeps {
  hub: HaloHub
  push: (m: HaloPush) => number
  telegram: () => BotStatus | null
  discord: () => BotStatus | null
}

export class Links {
  /** When the Claude Code hook last showed up (fetched itself or asked), and from where. */
  hookSeen: { at: number; from: string } | null = null
  /** The laptop address the last link was made with, for commands in later updates. */
  private host = ''

  constructor(private d: LinkDeps, private now: () => number = Date.now) {}

  /** The hook was fetched or an ask came in: a waiting claude-code link is connected now. */
  sawHook(from: string) {
    const first = !this.hookSeen
    this.hookSeen = { at: this.now(), from }
    if (!first) return
    for (const l of Object.values(this.d.hub.links)) {
      if (l.source === 'claude-code' && l.state !== 'connected') this.publish(this.state(l.slot, 'claude-code', this.host))
    }
  }

  /** How `source` would fill `slot` right now. `host` is the laptop's address as the Spark sees it. */
  state(slot: string, source: LinkSource, host: string): LinkState {
    const base = `http://${host || '<laptop>:4173'}`
    const bot = (s: BotStatus | null, env: string, label: string): LinkState =>
      !s ? { slot, source, state: 'missing', detail: `add ${env} to .env.local, then restart npm run dev` }
        : s.name ? { slot, source, state: 'connected', detail: `${label} ${s.name}` }
          : s.error ? { slot, source, state: 'missing', detail: s.error }
            : { slot, source, state: 'waiting', detail: `signing in to ${label}` }
    switch (source) {
      case 'telegram': return bot(this.d.telegram(), 'TELEGRAM_BOT_TOKEN', 'Telegram')
      case 'discord': return bot(this.d.discord(), 'DISCORD_BOT_TOKEN and DISCORD_EVENTS_CHANNEL_ID', 'Discord')
      case 'claude-code': {
        const how = `mkdir -p ~/.claude && curl -fo ~/.claude/halo-hook.mjs ${base}/halo/hook.mjs && HALO_URL=${base} node ~/.claude/halo-hook.mjs --install`
        return this.hookSeen
          ? { slot, source, state: 'connected', detail: `Claude Code hook on ${this.hookSeen.from}`, how }
          : { slot, source, state: 'waiting', detail: 'run this on the Spark', how }
      }
      case 'webhook':
        return { slot, source, state: 'connected', detail: 'any app can POST to /notify', how: `curl -d "build passed" "${base}/notify?slot=${slot}&from=CI"` }
      case 'demo':
        return { slot, source, state: 'connected', detail: 'scripted demo items' }
    }
  }

  /** Point `slot` at `source`. A bot that filled another slot moves here. */
  link(slot: string, source: LinkSource, host: string): LinkState {
    for (const bot of [source === 'telegram' ? this.d.telegram() : null, source === 'discord' ? this.d.discord() : null]) {
      if (bot && bot.slot !== slot) {
        const old = bot.slot
        if (this.d.hub.sources[old] === source) delete this.d.hub.sources[old]
        bot.retarget(slot)
        if (this.d.hub.links[old]?.source === source) this.publish({ slot: old, source: 'demo', state: 'connected', detail: 'scripted demo items' })
      }
    }
    if (host) this.host = host
    const st = this.state(slot, source, host)
    // A source that can't run (no token) leaves the slot to the demo items.
    if (source === 'demo' || st.state === 'missing') delete this.d.hub.sources[slot]
    else this.d.hub.sources[slot] = source
    this.publish(st)
    return st
  }

  /** Keep the slot's state for /halo/items and push it to every tracker. */
  private publish(st: LinkState) {
    this.d.hub.links[st.slot] = st
    this.d.push({ t: 'haloLink', link: st })
  }
}

function readJson(req: IncomingMessage, max = 2000): Promise<unknown> {
  return new Promise(resolve => {
    let body = ''
    req.on('data', (c: Buffer) => { if (body.length <= max) body += c.toString() })
    req.on('end', () => { try { resolve(body.length > max ? null : JSON.parse(body)) } catch { resolve(null) } })
    req.on('error', () => resolve(null))
  })
}

function reply(res: ServerResponse, code: number, body: unknown) {
  res.statusCode = code
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

/** The address the Spark should use for this laptop: the Host it used, unless that is localhost. */
export function lanHost(host: string | undefined, lanIp: string | undefined): string {
  const h = host ?? ''
  if (lanIp && /^(localhost|127\.|\[::1\])/.test(h)) return `${lanIp}:${h.split(':').pop() || '4173'}`
  return h
}

/**
 * POST /halo/link {slot, source}: laptop only, because it changes where items
 * come from. Commands in the answer use the LAN address so they work on the Spark.
 */
export function linkHandler(links: Links, slots: string[], lanIp?: () => string | undefined) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') return reply(res, 405, { error: 'POST' })
    if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'laptop only' })
    const b = (await readJson(req)) as { slot?: unknown; source?: unknown } | null
    const slot = typeof b?.slot === 'string' ? b.slot : ''
    const source = LINK_SOURCES.find(s => s === b?.source)
    if (!slots.includes(slot) || !source) return reply(res, 400, { error: `slot (${slots.join(', ')}) and source (${LINK_SOURCES.join(', ')}) are required` })
    reply(res, 200, links.link(slot, source, lanHost(req.headers.host, lanIp?.())))
  }
}

/**
 * POST /halo/activity[?focus=on|off]: a busy ping (or the focus switch) for
 * every tracker. Open to the LAN so another machine can report activity; it
 * only delays non-urgent items, so a stray ping costs nothing.
 */
export function activityHandler(push: (m: HaloPush) => number) {
  return (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') return reply(res, 405, { error: 'POST' })
    const f = new URL(req.url ?? '/', 'http://halo').searchParams.get('focus')
    const focus = f === 'on' ? true : f === 'off' ? false : undefined
    req.resume()
    reply(res, 200, { trackers: push({ t: 'haloActivity', focus }) })
  }
}
