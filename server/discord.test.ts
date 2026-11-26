import { describe, expect, it } from 'vitest'
import { DiscordSource, discordConfig, itemFromMessage, plain, type DiscordMessage } from './discord'
import { HaloHub } from './hub'

const cfg = discordConfig({ DISCORD_BOT_TOKEN: 't0k', DISCORD_EVENTS_CHANNEL_ID: '42' })!
const NOW = Date.parse('2026-11-26T12:00:00Z')

const msg = (id: string, over: Partial<DiscordMessage> = {}): DiscordMessage => ({
  id, timestamp: '2026-11-26T10:00:00Z', content: `Event ${id}\nJun 9-11 · Amsterdam`, author: { id: 'u1', username: 'scout' }, ...over,
})

/** A fake Discord: serves `pages` for message polls and records every call. */
function fakeDiscord(pages: DiscordMessage[][]) {
  const calls: { url: string; method: string; body?: string; auth?: string }[] = []
  const http = (async (url: string, init: RequestInit = {}) => {
    const h = init.headers as Record<string, string>
    calls.push({ url, method: init.method ?? 'GET', body: init.body as string | undefined, auth: h.Authorization })
    const json = url.endsWith('/users/@me') ? { id: 'bot', username: 'halo' } : url.includes('/messages?') ? pages.shift() ?? [] : null
    return new Response(json === null ? null : JSON.stringify(json), { status: json === null ? 204 : 200 })
  }) as typeof fetch
  return { http, calls }
}

describe('discord source', () => {
  it('needs a token and a channel, with defaults for the rest', () => {
    expect(discordConfig({})).toBeNull()
    expect(discordConfig({ DISCORD_BOT_TOKEN: 'x' })).toBeNull()
    expect(cfg).toMatchObject({ slot: 'events', keepEmoji: '✅', skipEmoji: '❌', pollMs: 5000, lookbackMs: 48 * 3600_000 })
  })

  it('turns Discord markdown into plain HUD text', () => {
    expect(plain('**Big** news <@123> see [site](https://x.io) https://y.io `now`')).toBe('Big news see site now')
    expect(plain('<:party:9981> yay')).toBe(':party: yay')
  })

  it('reads embeds (title, description, short fields) and plain messages', () => {
    expect(itemFromMessage(msg('1', {
      content: '', embeds: [{ title: 'ETHDenver', description: 'Builder week', fields: [{ name: 'When', value: 'Feb 27' }, { name: 'Where', value: 'Denver' }, { name: 'Long', value: 'x'.repeat(50) }] }],
    }))).toEqual({ from: 'scout', text: 'ETHDenver. Builder week', meta: 'Feb 27 · Denver' })
    expect(itemFromMessage(msg('2'))).toEqual({ from: 'scout', text: 'Event 2', meta: 'Jun 9-11 · Amsterdam' })
    expect(itemFromMessage(msg('3', { content: '' }))).toBeNull()
  })

  it('polls oldest first, skips its own, old and already-reviewed messages, then only asks for newer ones', async () => {
    const { http, calls } = fakeDiscord([
      [
        msg('105'),
        msg('104', { author: { id: 'bot' } }),
        msg('103', { reactions: [{ me: true, emoji: { name: '✅' } }] }),
        msg('102', { timestamp: '2026-11-20T10:00:00Z' }),
        msg('101'),
      ],
      [msg('106')],
    ])
    const hub = new HaloHub(() => 1, () => 1)
    const src = new DiscordSource(cfg, hub, () => {}, http, () => NOW)
    await src.poll()
    expect(hub.list().items.map(i => i.text)).toEqual(['Event 101', 'Event 105'])
    expect(calls[0].auth).toBe('Bot t0k')
    await src.poll()
    expect(calls.at(-1)!.url).toContain('/channels/42/messages?after=105')
    expect(hub.list().items.map(i => i.text)).toEqual(['Event 101', 'Event 105', 'Event 106'])
  })

  it('keep and skip become reactions, a spoken reply becomes a reply that pings nobody', async () => {
    const { http, calls } = fakeDiscord([[msg('201'), msg('202'), msg('203')]])
    const hub = new HaloHub(() => 1, () => 1)
    const src = new DiscordSource(cfg, hub, () => {}, http, () => NOW)
    await src.poll()
    const [a, b, c] = hub.list().items
    hub.outcome(a.id, { do: 'approve' })
    hub.outcome(b.id, { do: 'skip' })
    hub.outcome(c.id, { do: 'send', text: 'Only if there is a hackathon track' })
    await new Promise(r => setTimeout(r, 0))
    const writes = calls.filter(x => x.method !== 'GET')
    expect(writes.map(w => `${w.method} ${w.url.replace('https://discord.com/api/v10', '')}`)).toEqual([
      `PUT /channels/42/messages/201/reactions/${encodeURIComponent('✅')}/@me`,
      `PUT /channels/42/messages/202/reactions/${encodeURIComponent('❌')}/@me`,
      'POST /channels/42/messages',
    ])
    expect(JSON.parse(writes[2].body!)).toEqual({ content: 'Only if there is a hackathon track', message_reference: { message_id: '203' }, allowed_mentions: { parse: [] } })
  })

  it('says what is wrong when Discord refuses', async () => {
    const http = (async () => new Response('{}', { status: 403 })) as unknown as typeof fetch
    const src = new DiscordSource(cfg, new HaloHub(() => 1, () => 1), () => {}, http, () => NOW)
    await expect(src.poll()).rejects.toThrow(/cannot see that channel/)
  })
})
