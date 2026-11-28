import { describe, expect, it } from 'vitest'
import { HaloHub } from './hub'
import { TelegramSource, senderName, telegramConfig, type TelegramUpdate } from './telegram'

const NOW = Date.parse('2026-11-26T12:00:00Z')
const sec = (ms: number) => Math.floor(ms / 1000)

const upd = (id: number, text: string, over: Partial<NonNullable<TelegramUpdate['message']>> = {}): TelegramUpdate => ({
  update_id: id,
  message: { message_id: 500 + id, date: sec(NOW - 60_000), text, chat: { id: 77, type: 'private', first_name: 'Maya' }, from: { id: 77, first_name: 'Maya', last_name: 'Chen' }, ...over },
})

/** A fake Bot API: getMe, then `pages` for each getUpdates; records every call. */
function fakeTelegram(pages: TelegramUpdate[][], status = 200) {
  const calls: { method: string; url: string; body: Record<string, unknown> }[] = []
  const http = (async (url: string, init: RequestInit = {}) => {
    const method = url.split('/').pop()!
    calls.push({ method, url, body: JSON.parse(String(init.body ?? '{}')) })
    if (status !== 200) return new Response(JSON.stringify({ ok: false, description: 'Unauthorized' }), { status })
    const result = method === 'getMe' ? { username: 'halo_g2_bot' } : method === 'getUpdates' ? pages.shift() ?? [] : { message_id: 1 }
    return new Response(JSON.stringify({ ok: true, result }), { status: 200 })
  }) as typeof fetch
  return { http, calls }
}

describe('telegram source', () => {
  it('needs a token; the allowlist, slot and lookback are optional', () => {
    expect(telegramConfig({})).toBeNull()
    expect(telegramConfig({ TELEGRAM_BOT_TOKEN: '  ' })).toBeNull()
    expect(telegramConfig({ TELEGRAM_BOT_TOKEN: 't' })).toMatchObject({ allowed: null, slot: 'chat', lookbackMs: 600_000 })
    const c = telegramConfig({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_ALLOWED_CHAT_IDS: '77, -100123,', TELEGRAM_SLOT: 'web', TELEGRAM_LOOKBACK_MIN: '2' })!
    expect([...c.allowed!]).toEqual(['77', '-100123'])
    expect(c).toMatchObject({ slot: 'web', lookbackMs: 120_000 })
  })

  it('names the sender, with the group title for groups', () => {
    const m = upd(1, 'hi').message!
    expect(senderName(m)).toBe('Maya Chen')
    expect(senderName({ ...m, from: { id: 1, username: 'mc' } })).toBe('@mc')
    expect(senderName({ ...m, chat: { id: -5, type: 'group', title: 'Launch' } })).toBe('Maya Chen · Launch')
  })

  it('takes the chat slot, turns messages into items, and skips commands, bots, old and blocked chats', async () => {
    const { http, calls } = fakeTelegram([[
      upd(1, '/start'),
      upd(2, 'Can you  review\nthe deck tonight?'),
      upd(3, 'beep', { from: { id: 9, is_bot: true } }),
      upd(4, 'old news', { date: sec(NOW - 3600_000) }),
      upd(5, 'spam', { chat: { id: 66, type: 'private' }, from: { id: 66, first_name: 'X' } }),
      upd(6, '', { caption: 'photo caption' }),
    ], []])
    const hub = new HaloHub(() => 1, () => 1)
    const log: string[] = []
    const cfg = telegramConfig({ TELEGRAM_BOT_TOKEN: 'T', TELEGRAM_ALLOWED_CHAT_IDS: '77' })!
    // Without HALO_LIVE_SLOTS listing chat, the scripts keep the slot (the demo video's Philippe).
    const guest = new TelegramSource(cfg, hub, () => {}, fakeTelegram([]).http, () => NOW)
    guest.start()
    expect(hub.sources.chat).toBeUndefined()
    guest.stop()
    const owner = new TelegramSource({ ...cfg, claim: true }, hub, () => {}, fakeTelegram([]).http, () => NOW)
    owner.start()
    expect(hub.sources.chat).toBe('telegram')
    owner.stop()
    expect(hub.sources.chat).toBeUndefined()
    expect(telegramConfig({ TELEGRAM_BOT_TOKEN: 'T', HALO_LIVE_SLOTS: 'repo, chat' })!.claim).toBe(true)
    expect(telegramConfig({ TELEGRAM_BOT_TOKEN: 'T', HALO_LIVE_SLOTS: 'repo' })!.claim).toBe(false)

    const src = new TelegramSource(cfg, hub, l => log.push(l), http, () => NOW)

    await src.poll()
    expect(calls.map(c => c.method)).toEqual(['getMe', 'getUpdates'])
    expect(calls[0].url).toBe('https://api.telegram.org/botT/getMe')
    expect(calls[1].body).toMatchObject({ offset: 0, timeout: 25, allowed_updates: ['message'] })
    expect(hub.list().items.map(i => [i.slot, i.source, i.from, i.text])).toEqual([
      ['chat', 'telegram', 'Maya Chen', 'Can you review the deck tonight?'],
      ['chat', 'telegram', 'Maya Chen', 'photo caption'],
    ])
    expect(log.some(l => l.includes('@halo_g2_bot'))).toBe(true)
    expect(log.some(l => l.includes('chat 66') && l.includes('TELEGRAM_ALLOWED_CHAT_IDS'))).toBe(true)

    await src.poll()
    expect(calls.at(-1)!.body.offset).toBe(7)
    expect(calls.filter(c => c.method === 'getMe')).toHaveLength(1)
  })

  it('sends Jeff’s reply back as a reply to that message; dismiss sends nothing', async () => {
    const { http, calls } = fakeTelegram([[upd(1, 'Lunch Friday?'), upd(2, 'And the deck?')]])
    const hub = new HaloHub(() => 1, () => 1)
    const src = new TelegramSource(telegramConfig({ TELEGRAM_BOT_TOKEN: 'T' })!, hub, () => {}, http, () => NOW)
    await src.poll()
    const [a, b] = hub.list().items
    hub.outcome(b.id, { do: 'skip' })
    hub.outcome(a.id, { do: 'send', text: 'Yes, 12:30 works.' })
    await new Promise(r => setTimeout(r, 0))
    const sent = calls.filter(c => c.method === 'sendMessage')
    expect(sent).toHaveLength(1)
    expect(sent[0].body).toEqual({ chat_id: 77, text: 'Yes, 12:30 works.', reply_parameters: { message_id: 501, allow_sending_without_reply: true } })
  })

  it('explains a refused token', async () => {
    const { http } = fakeTelegram([], 401)
    const src = new TelegramSource(telegramConfig({ TELEGRAM_BOT_TOKEN: 'bad' })!, new HaloHub(() => 1, () => 1), () => {}, http, () => NOW)
    await expect(src.poll()).rejects.toThrow(/TELEGRAM_BOT_TOKEN/)
  })
})

describe('telegram image send (look and grab)', () => {
  const formHttp = () => {
    const calls: { method: string; form: FormData }[] = []
    const http = (async (url: string, init: RequestInit = {}) => {
      calls.push({ method: url.split('/').pop()!, form: init.body as FormData })
      return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 })
    }) as typeof fetch
    return { http, calls }
  }

  it("goes to Jeff's own chat only: the owner id, or the one allowed id", () => {
    expect(telegramConfig({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_ALLOWED_CHAT_IDS: '77' })!.owner).toBe('77')
    expect(telegramConfig({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_ALLOWED_CHAT_IDS: '77,88' })!.owner).toBeNull()
    expect(telegramConfig({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_ALLOWED_CHAT_IDS: '77,88', TELEGRAM_OWNER_CHAT_ID: '88' })!.owner).toBe('88')
    expect(telegramConfig({ TELEGRAM_BOT_TOKEN: 't' })!.owner).toBeNull()
  })

  it('posts a PNG with sendPhoto and an SVG with sendDocument, to the owner chat', async () => {
    const { http, calls } = formHttp()
    const src = new TelegramSource(telegramConfig({ TELEGRAM_BOT_TOKEN: 'T', TELEGRAM_ALLOWED_CHAT_IDS: '77' })!, new HaloHub(() => 1, () => 1), () => {}, http, () => NOW)
    await src.sendImage(new Uint8Array([137, 80, 78, 71]), 'image/png', 'logo.png', 'UnitedXR')
    await src.sendImage(new TextEncoder().encode('<svg/>'), 'image/svg+xml', 'logo.svg', '')
    expect(calls.map(c => c.method)).toEqual(['sendPhoto', 'sendDocument'])
    expect(calls[0].form.get('chat_id')).toBe('77')
    expect(calls[0].form.get('caption')).toBe('UnitedXR')
    expect((calls[0].form.get('photo') as File).name).toBe('logo.png')
    expect(calls[1].form.get('document')).toBeTruthy()
    expect(calls[1].form.get('caption')).toBeNull()
  })

  it('refuses without an owner chat', async () => {
    const { http, calls } = formHttp()
    const src = new TelegramSource(telegramConfig({ TELEGRAM_BOT_TOKEN: 'T' })!, new HaloHub(() => 1, () => 1), () => {}, http, () => NOW)
    await expect(src.sendImage(new Uint8Array([1]), 'image/png', 'a.png', '')).rejects.toThrow(/OWNER/)
    expect(calls).toEqual([])
  })
})
