import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import type { HaloPush } from '../src/shared/protocol'
import { HaloHub } from './hub'
import { Links, activityHandler, lanHost, linkHandler, type BotStatus } from './link'

function setup(bots: { telegram?: BotStatus; discord?: BotStatus } = {}) {
  const pushed: HaloPush[] = []
  const hub = new HaloHub(m => { pushed.push(m); return 1 }, () => 1)
  const links = new Links({ hub, push: m => { pushed.push(m); return 1 }, telegram: () => bots.telegram ?? null, discord: () => bots.discord ?? null })
  return { hub, links, pushed }
}

const bot = (over: Partial<BotStatus> = {}): BotStatus => {
  const b: BotStatus = { name: '', error: '', slot: 'chat', retarget(s) { b.slot = s }, ...over }
  return b
}

let http: Server | null = null
afterEach(() => { http?.close(); http = null })
async function serve(fn: never) {
  http = createServer(fn)
  await new Promise<void>(r => http!.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(http.address() as AddressInfo).port}`
}

describe('linking a slot', () => {
  it('says what is missing when a bot has no token, and never asks for one', () => {
    const { links, hub, pushed } = setup()
    const st = links.link('chat', 'telegram', '192.168.1.5:4173')
    expect(st).toMatchObject({ slot: 'chat', source: 'telegram', state: 'missing' })
    expect(st.detail).toContain('TELEGRAM_BOT_TOKEN to .env.local')
    expect(hub.sources.chat).toBeUndefined() // keeps its demo items until the bot runs
    expect(pushed).toEqual([{ t: 'haloLink', link: st }])
    expect(hub.list().links).toEqual([st])
  })

  it('connects a signed-in bot and moves it to the slot it was linked to', () => {
    const tg = bot({ name: '@halo_g2_bot' })
    const { links, hub, pushed } = setup({ telegram: tg })
    hub.sources.chat = 'telegram'
    hub.links.chat = { slot: 'chat', source: 'telegram', state: 'connected', detail: '' }
    const st = links.link('web', 'telegram', 'x')
    expect(st).toMatchObject({ slot: 'web', state: 'connected', detail: 'Telegram @halo_g2_bot' })
    expect(tg.slot).toBe('web')
    expect(hub.sources).toEqual({ web: 'telegram' })
    // The slot it left goes back to the demo, and the HUD hears about both.
    expect(pushed.map(p => p.t === 'haloLink' && `${p.link.slot}:${p.link.source}`)).toEqual(['chat:demo', 'web:telegram'])
  })

  it('waits for the Claude Code hook, then lights the slot when the hook shows up', () => {
    const { links, pushed } = setup()
    const st = links.link('repo', 'claude-code', '192.168.1.5:4173')
    expect(st.state).toBe('waiting')
    expect(st.how).toContain('curl -fo ~/.claude/halo-hook.mjs http://192.168.1.5:4173/halo/hook.mjs')
    expect(st.how).toContain('HALO_URL=http://192.168.1.5:4173 node ~/.claude/halo-hook.mjs --install')
    links.sawHook('192.168.1.20')
    const last = pushed.at(-1)!
    expect(last).toMatchObject({ t: 'haloLink', link: { slot: 'repo', state: 'connected', detail: 'Claude Code hook on 192.168.1.20' } })
    expect(last.t === 'haloLink' && last.link.how).toContain('HALO_URL=http://192.168.1.5:4173 ')
    links.sawHook('192.168.1.20')
    expect(pushed.length).toBe(2)
  })

  it('gives a webhook its curl, and demo hands the slot back to the script', () => {
    const { links, hub } = setup()
    expect(links.link('web', 'webhook', 'h:4173').how).toBe('curl -d "build passed" "http://h:4173/notify?slot=web&from=CI"')
    expect(hub.sources.web).toBe('webhook')
    expect(links.link('web', 'demo', 'h').state).toBe('connected')
    expect(hub.sources.web).toBeUndefined()
  })

  it('uses the LAN address in commands when the panel is on localhost', () => {
    expect(lanHost('localhost:4173', '192.168.68.83')).toBe('192.168.68.83:4173')
    expect(lanHost('100.64.0.10:4173', '192.168.68.83')).toBe('100.64.0.10:4173')
    expect(lanHost('127.0.0.1:4173', undefined)).toBe('127.0.0.1:4173')
  })

  it('POST /halo/link checks its input; /halo/activity pushes focus pings', async () => {
    const { links } = setup()
    let url = await serve(linkHandler(links, ['chat', 'repo'], () => '10.0.0.2') as never)
    const post = (body: unknown) => fetch(url, { method: 'POST', body: JSON.stringify(body) })
    expect((await post({ slot: 'nope', source: 'demo' })).status).toBe(400)
    expect((await post({ slot: 'chat', source: 'carrier pigeon' })).status).toBe(400)
    const res = await post({ slot: 'repo', source: 'webhook' })
    expect(res.status).toBe(200)
    expect((await res.json()).how).toContain('http://10.0.0.2:')
    http!.close()

    const pushed: HaloPush[] = []
    url = await serve(activityHandler(m => { pushed.push(m); return 2 }) as never)
    expect(await (await fetch(`${url}/halo/activity?focus=on`, { method: 'POST' })).json()).toEqual({ trackers: 2 })
    await fetch(`${url}/halo/activity`, { method: 'POST' })
    expect(pushed).toEqual([{ t: 'haloActivity', focus: true }, { t: 'haloActivity', focus: undefined }])
  })
})
