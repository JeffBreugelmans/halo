/**
 * Telegram as a live halo source: messages people send to Jeff's bot land in
 * the chat slot (Claude summarises them and drafts replies), and the reply he
 * picks, nods or speaks on the glasses goes back to that Telegram chat.
 *
 * Long polling with the Bot API (no public URL, no webhook, no dependency):
 *   GET  /bot<token>/getUpdates?timeout=25&offset=…   held open up to 25 s
 *   POST /bot<token>/sendMessage                       his reply, as a reply to their message
 *
 * Environment (.env.local, git-ignored):
 *   TELEGRAM_BOT_TOKEN          from @BotFather (/newbot)
 *   TELEGRAM_ALLOWED_CHAT_IDS   comma-separated chat ids allowed onto the glasses
 *                               (recommended; without it anyone who finds the bot can)
 *   TELEGRAM_OWNER_CHAT_ID      Jeff's own chat, for images sent with look and grab
 *                               (default: the only id in TELEGRAM_ALLOWED_CHAT_IDS)
 *   TELEGRAM_SLOT               halo slot to fill (default chat)
 *   TELEGRAM_LOOKBACK_MIN       on start, show messages this recent (default 10)
 *   HALO_LIVE_SLOTS             list chat here (repo,chat) to hand the slot to Telegram:
 *                               no scripted chat items then. Without it Telegram
 *                               messages arrive between the scripted ones.
 * Without the token nothing starts, and the slot keeps its scripted items.
 *
 * A bot only sees messages sent to the bot itself, never Jeff's own chats.
 * The other person has to open the bot and press Start (or send it anything)
 * before it can message them.
 */
import type { Outcome } from '../src/shared/protocol.ts'
import type { HaloHub } from './hub.ts'

const API = 'https://api.telegram.org'

export interface TelegramConfig {
  token: string
  allowed: Set<string> | null
  /** Jeff's own chat, where look-and-grab sends images: TELEGRAM_OWNER_CHAT_ID, or the only allowed id. */
  owner: string | null
  slot: string
  lookbackMs: number
  pollSec: number
  /** The slot is listed in HALO_LIVE_SLOTS: Telegram owns it and scripts stay out. */
  claim: boolean
}

const liveSlots = (env: Record<string, string | undefined>) => (env.HALO_LIVE_SLOTS ?? '').split(',').map(s => s.trim())

export function telegramConfig(env: Record<string, string | undefined>): TelegramConfig | null {
  const token = env.TELEGRAM_BOT_TOKEN?.trim()
  if (!token) return null
  const slot = env.TELEGRAM_SLOT?.trim() || 'chat'
  const ids = (env.TELEGRAM_ALLOWED_CHAT_IDS ?? '').split(',').map(s => s.trim()).filter(Boolean)
  return {
    token,
    allowed: ids.length ? new Set(ids) : null,
    owner: env.TELEGRAM_OWNER_CHAT_ID?.trim() || (ids.length === 1 ? ids[0] : null),
    slot,
    lookbackMs: Math.max(1, Number(env.TELEGRAM_LOOKBACK_MIN) || 10) * 60_000,
    pollSec: 25,
    claim: liveSlots(env).includes(slot),
  }
}

/** The parts of a Telegram Update this source reads. */
export interface TelegramUpdate {
  update_id: number
  message?: {
    message_id: number
    date: number
    text?: string
    caption?: string
    chat: { id: number; type: string; title?: string; first_name?: string; username?: string }
    from?: { id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string }
  }
}

/** Who a message is from, as the card's title. */
export function senderName(m: NonNullable<TelegramUpdate['message']>): string {
  const f = m.from
  const name = [f?.first_name, f?.last_name].filter(Boolean).join(' ') || (f?.username ? `@${f.username}` : '')
  const who = name || m.chat.first_name || 'Telegram'
  return m.chat.type === 'private' || !m.chat.title ? who : `${who} · ${m.chat.title}`
}

export class TelegramSource {
  private offset = 0
  private botName = ''
  private stopped = false
  private abort: AbortController | null = null
  private told = new Set<string>()
  lastError = ''

  constructor(
    private cfg: TelegramConfig,
    private hub: HaloHub,
    private log: (msg: string) => void = () => {},
    private http: typeof fetch = fetch,
    private now: () => number = Date.now,
  ) {}

  /** For the link panel: the bot's @name once signed in, the last error, its slot. */
  get name() { return this.botName ? `@${this.botName}` : '' }
  get error() { return this.lastError }
  get slot() { return this.cfg.slot }
  /** Fill another slot from now on (linked from the laptop panel). */
  retarget(slot: string) { this.cfg.slot = slot }

  start() {
    if (this.cfg.claim) this.hub.sources[this.cfg.slot] = 'telegram'
    void this.loop()
  }

  stop() {
    this.stopped = true
    this.abort?.abort()
    if (this.hub.sources[this.cfg.slot] === 'telegram') delete this.hub.sources[this.cfg.slot]
  }

  private async loop() {
    while (!this.stopped) {
      try {
        await this.poll()
        this.lastError = ''
      } catch (e) {
        if (this.stopped) return
        const msg = String(e instanceof Error ? e.message : e)
        if (msg !== this.lastError) this.log(`telegram: ${msg}`)
        this.lastError = msg
        await new Promise(r => setTimeout(r, 5000))
      }
    }
  }

  private async api<T>(method: string, body: Record<string, unknown>, timeoutMs = 15_000): Promise<T> {
    if (this.stopped && method !== 'sendMessage') throw new Error('stopped')
    this.abort = new AbortController()
    const timer = setTimeout(() => this.abort?.abort(), timeoutMs)
    try {
      const res = await this.http(`${API}/bot${this.cfg.token}/${method}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: this.abort.signal,
      }).catch((e: Error & { cause?: { code?: string } }) => {
        throw new Error(this.stopped ? 'stopped' : `can't reach api.telegram.org (${e.cause?.code ?? e.message})`)
      })
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string; parameters?: { retry_after?: number } }
      if (res.status === 401 || res.status === 404) throw new Error('the bot token was refused: check TELEGRAM_BOT_TOKEN')
      if (res.status === 409) throw new Error('another program is reading this bot (a second dev server, or a webhook is set)')
      if (res.status === 429) throw new Error(`rate limited, retry after ${j.parameters?.retry_after ?? '?'} s`)
      if (!j.ok) throw new Error(j.description ?? `Telegram ${res.status}`)
      return j.result as T
    } finally {
      clearTimeout(timer)
    }
  }

  /** One long poll: new messages become halo items. */
  async poll() {
    if (!this.botName) {
      const me = await this.api<{ username?: string }>('getMe', {})
      this.botName = me.username ?? 'bot'
      const who = this.cfg.allowed ? `chats ${[...this.cfg.allowed].join(', ')}` : 'anyone who messages it (set TELEGRAM_ALLOWED_CHAT_IDS to limit)'
      this.log(`telegram: listening as @${this.botName} for the ${this.cfg.slot} slot, from ${who}`)
    }
    const updates = await this.api<TelegramUpdate[]>(
      'getUpdates', { offset: this.offset, timeout: this.cfg.pollSec, allowed_updates: ['message'] }, (this.cfg.pollSec + 10) * 1000,
    )
    for (const u of updates) {
      this.offset = Math.max(this.offset, u.update_id + 1)
      this.take(u)
    }
  }

  private take(u: TelegramUpdate) {
    const m = u.message
    if (!m || m.from?.is_bot) return
    const text = (m.text || m.caption || '').replace(/\s+/g, ' ').trim()
    if (!text || text.startsWith('/')) return // /start and other commands
    if (this.now() - m.date * 1000 > this.cfg.lookbackMs) return
    const chat = String(m.chat.id)
    if (this.cfg.allowed && !this.cfg.allowed.has(chat)) {
      if (!this.told.has(chat)) this.log(`telegram: ignored a message from chat ${chat} (${senderName(m)}): not in TELEGRAM_ALLOWED_CHAT_IDS`)
      this.told.add(chat)
      return
    }
    if (!this.cfg.allowed && !this.told.has(chat)) {
      this.log(`telegram: first message from chat ${chat} (${senderName(m)})`)
      this.told.add(chat)
    }
    this.hub.add({ slot: this.cfg.slot, source: 'telegram', via: 'Telegram', from: senderName(m), text: text.slice(0, 400) }, o => void this.apply(m.chat.id, m.message_id, o))
  }

  /** Jeff's own chat id, if known (look and grab sends there only). */
  get owner() { return this.cfg.owner }

  /**
   * Look and grab: post an image in Jeff's own chat. Photos go as sendPhoto;
   * SVG and anything Telegram can't show as a photo go as a document.
   */
  async sendImage(bytes: Uint8Array, mime: string, filename: string, caption: string) {
    const chat = this.cfg.owner
    if (!chat) throw new Error('no TELEGRAM_OWNER_CHAT_ID')
    const photo = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mime) && bytes.length < 10_000_000
    const form = new FormData()
    form.append('chat_id', chat)
    if (caption) form.append('caption', caption.slice(0, 1000))
    form.append(photo ? 'photo' : 'document', new Blob([new Uint8Array(bytes)], { type: mime }), filename)
    const res = await this.http(`${API}/bot${this.cfg.token}/${photo ? 'sendPhoto' : 'sendDocument'}`, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) })
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string }
    if (!j.ok) throw new Error(j.description ?? `Telegram ${res.status}`)
  }

  /** Jeff's reply on the glasses → that Telegram chat. Dismiss sends nothing. */
  async apply(chatId: number, messageId: number, o: Outcome) {
    if (o.do !== 'send') return
    try {
      await this.api('sendMessage', {
        chat_id: chatId, text: o.text.slice(0, 4000),
        reply_parameters: { message_id: messageId, allow_sending_without_reply: true },
      })
      this.log(`telegram: replied in chat ${chatId}`)
    } catch (e) {
      this.log(`telegram: could not reply in chat ${chatId}: ${e instanceof Error ? e.message : e}`)
    }
  }
}

// On globalThis, not in a module variable: when vite.config.ts or .env.local
// changes, Vite restarts the server with a fresh copy of this module, and the
// old poller (still running in the same process) has to be found and stopped,
// or two readers fight over the bot (409) and messages go to the old one.
const HANDLE = Symbol.for('spatialg2.halo.telegram')
const g = globalThis as { [HANDLE]?: TelegramSource | null }

/** The running source, if a token is set. */
export const telegramRunning = () => g[HANDLE] ?? null

/** Start the Telegram source if it is configured; a dev-server restart replaces the old one. */
export function startTelegram(hub: HaloHub, env: Record<string, string | undefined>, log: (msg: string) => void): TelegramSource | null {
  g[HANDLE]?.stop()
  g[HANDLE] = null
  const cfg = telegramConfig(env)
  if (!cfg) return null
  const src = new TelegramSource(cfg, hub, log)
  g[HANDLE] = src
  src.start()
  return src
}
