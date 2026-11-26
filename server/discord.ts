/**
 * Discord as a live halo source: the event suggestions Jeff reviews in a
 * Discord channel today show up in the halo's events slot, and keep / skip on
 * the glasses goes back to Discord as a reaction on that message.
 *
 * Plain REST polling with a bot token (no gateway, no extra dependency):
 *   GET  /channels/{id}/messages?after=…   every DISCORD_POLL_SEC (default 5)
 *   PUT  /channels/{id}/messages/{msg}/reactions/{emoji}/@me    keep / skip
 *   POST /channels/{id}/messages (a reply)                       a spoken reply
 *
 * Environment (.env.local, git-ignored):
 *   DISCORD_BOT_TOKEN           the bot's token (Developer Portal → Bot)
 *   DISCORD_EVENTS_CHANNEL_ID   the channel the suggestions are posted in
 *   DISCORD_SLOT                halo slot to fill (default events)
 *   DISCORD_KEEP_EMOJI          reaction for keep (default ✅)
 *   DISCORD_SKIP_EMOJI          reaction for skip (default ❌)
 *   DISCORD_LOOKBACK_HOURS      on start, show unreviewed messages this recent (default 48)
 *   HALO_LIVE_SLOTS             list events here to hand the slot to Discord (no scripted
 *                               picks then); without it Discord posts arrive between them
 *   DISCORD_FROM_USER_IDS       only take messages from these authors (e.g. Confetti
 *                               Bot's user id), so chat in the channel stays off the glasses
 * Without the token or the channel nothing starts, and the slot keeps its mock items.
 *
 * Confetti Bot's format (#confetti-updates): an optional "[Conference Confetti]
 * 3 events…" header, then one message per event: "**Title** · dates · city",
 * a description, "Why: …", "Agenda: …" and a link, with ✅ and ❌ pre-added by
 * Confetti Bot itself. The card shows the title and the Why line, with dates ·
 * city as its fact line. A ✅ or ❌ count above 1 means someone already answered
 * it, so it stays off the glasses.
 *
 * Keep / skip are reactions by THIS bot, not by Jeff's own account (Discord
 * doesn't let a bot react as a person). Confetti Bot counts only Jeff's
 * reaction today, so it has to accept this bot's user id too; the dev server
 * logs that id when it starts.
 *
 * The bot needs View Channel, Read Message History and Add Reactions in that
 * channel (Send Messages for spoken replies), and the Message Content intent
 * switched on in the Developer Portal, or Discord sends it messages with the
 * text and embeds blanked out.
 */
import type { Outcome } from '../src/shared/protocol.ts'
import type { HaloHub } from './hub.ts'

const API = 'https://discord.com/api/v10'

export interface DiscordConfig {
  token: string
  channelId: string
  slot: string
  keepEmoji: string
  skipEmoji: string
  pollMs: number
  lookbackMs: number
  fromIds: Set<string> | null
  /** The slot is listed in HALO_LIVE_SLOTS: Discord owns it and scripts stay out. */
  claim: boolean
}

const ids = (v?: string) => {
  const l = (v ?? '').split(',').map(x => x.trim()).filter(Boolean)
  return l.length ? new Set(l) : null
}

export function discordConfig(env: Record<string, string | undefined>): DiscordConfig | null {
  const token = env.DISCORD_BOT_TOKEN?.trim()
  const channelId = env.DISCORD_EVENTS_CHANNEL_ID?.trim()
  if (!token || !channelId) return null
  const slot = env.DISCORD_SLOT?.trim() || 'events'
  return {
    token, channelId,
    slot,
    keepEmoji: env.DISCORD_KEEP_EMOJI?.trim() || '✅',
    skipEmoji: env.DISCORD_SKIP_EMOJI?.trim() || '❌',
    pollMs: Math.max(2, Number(env.DISCORD_POLL_SEC) || 5) * 1000,
    lookbackMs: Math.max(1, Number(env.DISCORD_LOOKBACK_HOURS) || 48) * 3600_000,
    fromIds: ids(env.DISCORD_FROM_USER_IDS),
    claim: (env.HALO_LIVE_SLOTS ?? '').split(',').map(s => s.trim()).includes(slot),
  }
}

/** The parts of a Discord message object this source reads. */
export interface DiscordMessage {
  id: string
  timestamp: string
  content?: string
  author?: { id: string; username?: string; global_name?: string | null; bot?: boolean }
  embeds?: { title?: string; description?: string; url?: string; fields?: { name: string; value: string }[]; footer?: { text?: string } }[]
  reactions?: { me?: boolean; count?: number; emoji?: { name?: string | null } }[]
}

/** Markdown and links → plain text for the HUD. */
export function plain(s: string): string {
  return s
    .replace(/<a?:(\w+):\d+>/g, ':$1:') // custom emoji
    .replace(/<[@#][!&]?\d+>/g, '')      // mentions
    .replace(/\[([^\]]+)\]\((?:https?:)?[^)]*\)/g, '$1') // [text](url)
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_~`>|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * A Confetti Bot event post → the card. The "**Title** · dates · city" line
 * starts the event; anything before it (the "[Conference Confetti] …" header)
 * only names the source. Null if the message has no event line.
 */
export function confettiEvent(content: string, from: string): { from: string; text: string; meta?: string } | null {
  const lines = content.split('\n').map(l => l.trim()).filter(Boolean)
  const at = lines.findIndex(l => /^\*\*[^*]+\*\*/.test(l))
  if (at < 0) return null
  const label = lines.slice(0, at).join(' ').match(/^\[([^\]]+)\]/)?.[1]
  const head = lines[at].match(/^\*\*([^*]+)\*\*(.*)$/)!
  const facts = head[2].split('·').map(plain).filter(Boolean)
  const rest = lines.slice(at + 1)
  const why = rest.find(l => /^why:/i.test(l))?.replace(/^why:\s*/i, '')
  const about = rest.find(l => !/^(why|agenda):/i.test(l) && !/^<?https?:/.test(l))
  const text = plain(`${head[1].trim()}. ${why ?? about ?? ''}`).replace(/\.\s*$/, '.')
  return { from: label ?? from, text, meta: facts.join(' · ') || undefined }
}

/**
 * A suggestion message → the card's text and fact line. Embeds (what most
 * bots and webhooks post) give title + description, and their fields give the
 * fact line ("Jun 9-11 · Amsterdam · 92%"). A plain message gives its first
 * line as the text and the next line as the fact line.
 */
export function itemFromMessage(m: DiscordMessage): { from: string; text: string; meta?: string } | null {
  const from = m.author?.global_name || m.author?.username || 'Discord'
  const e = m.embeds?.find(x => x.title || x.description)
  if (e) {
    const text = plain([e.title, e.description].filter(Boolean).join('. '))
    const facts = (e.fields ?? []).map(f => plain(f.value)).filter(v => v && v.length <= 40).slice(0, 3)
    if (text) return { from, text, meta: facts.length ? facts.join(' · ') : plain(e.footer?.text ?? '') || undefined }
  }
  const ev = confettiEvent(m.content ?? '', from)
  if (ev) return ev
  // A header with no event of its own ("[Conference Confetti] 3 events…").
  if (/^\s*\[[^\]]+\]/.test(m.content ?? '')) return null
  const lines = (m.content ?? '').split('\n').map(plain).filter(Boolean)
  if (!lines.length) return null
  return { from, text: lines[0], meta: lines.slice(1).join(' · ').slice(0, 80) || undefined }
}

/** Snowflake ids compare as big integers, not strings. */
const newer = (a: string, b: string) => BigInt(a) > BigInt(b)

export class DiscordSource {
  private after: string | null = null
  private botId: string | null = null
  private botName = ''
  private timer: ReturnType<typeof setTimeout> | null = null
  /** Messages already on the glasses, so a poll never adds one twice. */
  private shown = new Set<string>()
  private stopped = false
  lastError = ''

  constructor(
    private cfg: DiscordConfig,
    private hub: HaloHub,
    private log: (msg: string) => void = () => {},
    private http: typeof fetch = fetch,
    private now: () => number = Date.now,
  ) {}

  /** For the link panel: the bot's name once signed in, the last error, its slot. */
  get name() { return this.botName }
  get error() { return this.lastError }
  get slot() { return this.cfg.slot }
  /** Fill another slot from now on (linked from the laptop panel). */
  retarget(slot: string) { this.cfg.slot = slot }

  start() {
    if (this.cfg.claim) this.hub.sources[this.cfg.slot] = 'discord'
    void this.loop()
  }

  stop() {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    if (this.hub.sources[this.cfg.slot] === 'discord') delete this.hub.sources[this.cfg.slot]
  }

  private async loop() {
    if (this.stopped) return
    try {
      await this.poll()
      if (this.lastError) this.log('discord: channel readable now')
      this.lastError = ''
    } catch (e) {
      const msg = String(e instanceof Error ? e.message : e)
      if (msg !== this.lastError) this.log(`discord: ${msg}`)
      this.lastError = msg
    }
    if (!this.stopped) this.timer = setTimeout(() => void this.loop(), this.cfg.pollMs)
  }

  private async api(path: string, init: RequestInit = {}): Promise<unknown> {
    const res = await this.http(`${API}${path}`, {
      ...init,
      headers: {
        Authorization: `Bot ${this.cfg.token}`,
        'User-Agent': 'DiscordBot (halo, 0.1)',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    })
    if (res.status === 401) throw new Error('401: check DISCORD_BOT_TOKEN')
    if (res.status === 403) throw new Error('403: the bot cannot see that channel, or lacks Read Message History / Add Reactions')
    if (res.status === 404) throw new Error('404: check DISCORD_EVENTS_CHANNEL_ID')
    if (res.status === 429) {
      const j = (await res.json().catch(() => ({}))) as { retry_after?: number }
      throw new Error(`rate limited, retry after ${j.retry_after ?? '?'} s`)
    }
    if (!res.ok) throw new Error(`Discord ${res.status}`)
    return res.status === 204 ? null : res.json()
  }

  /** One poll: new messages in the channel become halo items. Exported for tests via the class. */
  async poll() {
    if (!this.botId) {
      const me = (await this.api('/users/@me')) as { id: string; username?: string }
      this.botId = me.id
      this.botName = me.username ?? me.id
      this.log(`discord: signed in as ${me.username ?? me.id} (user id ${me.id}), watching channel ${this.cfg.channelId} for the ${this.cfg.slot} slot`)
      // Confetti Bot pre-adds ✅ / ❌ as itself and counts every reactor but
      // itself, so Halo has to react as a different bot to be counted.
      if (this.cfg.fromIds?.has(me.id)) this.log(`discord: WARNING this token is the bot that posts the picks (DISCORD_FROM_USER_IDS); its keep/skip won't count. Use a separate bot's token`)
      else this.log(`discord: keep/skip react as user id ${me.id}`)
    }
    const q = this.after ? `?after=${this.after}&limit=50` : '?limit=50'
    const msgs = ((await this.api(`/channels/${this.cfg.channelId}/messages${q}`)) as DiscordMessage[]) ?? []
    // Discord returns newest first; work oldest first so the queue keeps their order.
    msgs.sort((a, b) => (newer(a.id, b.id) ? 1 : -1))
    const first = this.after === null
    for (const m of msgs) {
      if (!this.after || newer(m.id, this.after)) this.after = m.id
      if (this.shown.has(m.id) || m.author?.id === this.botId) continue
      if (this.cfg.fromIds && !this.cfg.fromIds.has(m.author?.id ?? '')) continue
      if (first && this.now() - Date.parse(m.timestamp) > this.cfg.lookbackMs) continue
      if (this.reviewed(m)) continue
      const it = itemFromMessage(m)
      if (!it) continue
      this.shown.add(m.id)
      this.hub.add({ slot: this.cfg.slot, source: 'discord', ...it }, o => void this.apply(m.id, o))
    }
  }

  /**
   * Already answered: this bot reacted (from the glasses, before a restart), or
   * someone added ✅ / ❌ on top of the poster's own. A bot that pre-adds both
   * (Confetti Bot does) leaves a count of 1; a person who posts doesn't.
   */
  reviewed(m: DiscordMessage): boolean {
    const own = m.author?.bot ? 1 : 0
    return (m.reactions ?? []).some(r =>
      (r.emoji?.name === this.cfg.keepEmoji || r.emoji?.name === this.cfg.skipEmoji) && (r.me || (r.count ?? 0) > own))
  }

  /** Jeff's keep / skip / reply on the glasses → Discord. */
  async apply(messageId: string, o: Outcome) {
    const ch = `/channels/${this.cfg.channelId}`
    try {
      if (o.do === 'send') {
        await this.api(`${ch}/messages`, { method: 'POST', body: JSON.stringify({ content: o.text.slice(0, 1900), message_reference: { message_id: messageId }, allowed_mentions: { parse: [] } }) })
      } else {
        const emoji = encodeURIComponent(o.do === 'approve' ? this.cfg.keepEmoji : this.cfg.skipEmoji)
        await this.api(`${ch}/messages/${messageId}/reactions/${emoji}/@me`, { method: 'PUT' })
      }
      this.log(`discord: ${o.do === 'send' ? 'replied to' : o.do === 'approve' ? 'kept' : 'skipped'} ${messageId}`)
    } catch (e) {
      this.log(`discord: could not ${o.do} ${messageId}: ${e instanceof Error ? e.message : e}`)
    }
  }
}

// On globalThis for the same reason as telegram.ts: a Vite restart loads a fresh
// copy of this module while the old poller keeps running in the process, and
// two pollers would put every pick on the glasses twice.
const HANDLE = Symbol.for('spatialg2.halo.discord')
const g = globalThis as { [HANDLE]?: DiscordSource | null }

/** The running source, if its env vars are set. */
export const discordRunning = () => g[HANDLE] ?? null

/** Start the Discord source if it is configured; a restart of the dev server replaces the old one. */
export function startDiscord(hub: HaloHub, env: Record<string, string | undefined>, log: (msg: string) => void): DiscordSource | null {
  g[HANDLE]?.stop()
  g[HANDLE] = null
  const cfg = discordConfig(env)
  if (!cfg) return null
  const src = new DiscordSource(cfg, hub, log)
  g[HANDLE] = src
  src.start()
  return src
}
