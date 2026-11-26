import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import type { HaloPush } from '../src/shared/protocol'
import { HaloHub, askHandler, hookFileHandler, itemsHandler, outcomeHandler, parseAsk, takeHandler } from './hub'

const SLOTS = ['chat', 'web', 'repo', 'spark', 'events']

let http: Server | null = null
afterEach(() => new Promise<void>(r => (http ? http.close(() => r()) : r())))

function setup(trackers = 1) {
  const pushed: HaloPush[] = []
  const hub = new HaloHub(m => { pushed.push(m); return trackers }, () => trackers)
  const routes: Record<string, (req: never, res: never) => unknown> = {
    '/halo/ask': askHandler(hub, SLOTS) as never,
    '/halo/outcome': outcomeHandler(hub) as never,
    '/halo/items': itemsHandler(hub) as never,
  }
  http = createServer((req, res) => routes[new URL(req.url ?? '/', 'http://x').pathname]?.(req as never, res as never))
  return { hub, pushed, url: async () => {
    await new Promise<void>(r => http!.listen(0, '127.0.0.1', r))
    return `http://127.0.0.1:${(http!.address() as AddressInfo).port}`
  } }
}

const post = (url: string, body: unknown) => fetch(url, { method: 'POST', body: JSON.stringify(body) })
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 10)) }

describe('halo hub', () => {
  it('validates an ask', () => {
    expect(parseAsk(null, SLOTS)).toHaveProperty('error')
    expect(parseAsk({ slot: 'nope', text: 'x' }, SLOTS)).toHaveProperty('error')
    expect(parseAsk({ slot: 'repo', text: '  ' }, SLOTS)).toHaveProperty('error')
    const p = parseAsk({ slot: 'repo', text: 'Allow?', choices: ['Allow', '', 'Deny', 'x', 'y'], waitSec: 99999 }, SLOTS)
    expect(p).toEqual({ ask: { slot: 'repo', from: 'ask', text: 'Allow?', meta: undefined, choices: ['Allow', 'Deny', 'x'], source: 'ask' }, waitSec: 590 })
  })

  it('holds an ask until Jeff answers on the glasses, then returns his answer', async () => {
    const { hub, pushed, url } = setup()
    const base = await url()
    const pending = post(`${base}/halo/ask`, { slot: 'repo', from: 'Claude Code', text: 'Allow npm test?', choices: ['Allow', 'Deny'] })
    await until(() => pushed.length > 0)
    expect(pushed[0]).toMatchObject({ t: 'haloItem', item: { slot: 'repo', text: 'Allow npm test?', source: 'ask' } })
    const id = (pushed[0] as { item: { id: string } }).item.id
    expect((await (await fetch(`${base}/halo/items`)).json()).items).toHaveLength(1)
    const res = await post(`${base}/halo/outcome`, { id, outcome: { do: 'send', text: 'Allow' } })
    expect(await res.json()).toEqual({ delivered: true })
    expect(await (await pending).json()).toEqual({ outcome: { do: 'send', text: 'Allow' } })
    expect(hub.list().items).toHaveLength(0)
    // A second answer to the same item goes nowhere.
    expect(await (await post(`${base}/halo/outcome`, { id, outcome: { do: 'skip' } })).json()).toEqual({ delivered: false })
  })

  it('times out and takes the item off the glasses', async () => {
    const { pushed, url } = setup()
    const base = await url()
    const res = await post(`${base}/halo/ask`, { slot: 'spark', text: 'Keep training?', waitSec: 1 })
    expect(await res.json()).toEqual({ outcome: null, why: 'timeout' })
    expect(pushed.at(-1)).toMatchObject({ t: 'haloGone', why: 'timeout' })
  })

  it('takes the item off when the asker gives up', async () => {
    const { hub, pushed, url } = setup()
    const base = await url()
    const ac = new AbortController()
    const pending = fetch(`${base}/halo/ask`, { method: 'POST', body: JSON.stringify({ slot: 'repo', text: 'Allow?' }), signal: ac.signal }).catch(() => null)
    await until(() => pushed.length > 0)
    ac.abort()
    await pending
    await until(() => pushed.length > 1)
    expect(pushed[1]).toMatchObject({ t: 'haloGone', why: 'asker left' })
    expect(hub.list().items).toHaveLength(0)
  })

  it('answers at once when no tracker is open, and rejects bad answers', async () => {
    const { url } = setup(0)
    const base = await url()
    const res = await post(`${base}/halo/ask`, { slot: 'repo', text: 'Allow?' })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ outcome: null, why: 'no tracker open' })
    expect((await post(`${base}/halo/ask`, { slot: 'x', text: 'y' })).status).toBe(400)
    expect((await post(`${base}/halo/outcome`, { id: 'x1', outcome: { do: 'pay' } })).status).toBe(400)
  })

  it('calls the source back and lists the slots it fills', () => {
    const hub = new HaloHub(() => 1, () => 1)
    hub.sources.events = 'discord'
    let got: unknown = null
    const it = hub.add({ slot: 'events', from: 'bot', text: 'ETHGlobal', source: 'discord' }, o => { got = o })
    expect(hub.list()).toEqual({ items: [it], sources: { events: 'discord' }, links: [] })
    expect(hub.outcome(it.id, { do: 'approve' })).toBe(true)
    expect(got).toEqual({ do: 'approve' })
  })

  it('marks live slots from the environment and serves the hook script', async () => {
    const hub = new HaloHub(() => 1, () => 1)
    hub.sources.events = 'discord'
    hub.markLive(' repo, nope ,events', SLOTS)
    expect(hub.sources).toEqual({ repo: 'ask', events: 'discord' })
    http = createServer(hookFileHandler() as never)
    await new Promise<void>(r => http!.listen(0, '127.0.0.1', r))
    const res = await fetch(`http://127.0.0.1:${(http.address() as AddressInfo).port}/halo/hook.mjs`)
    expect(res.headers.get('content-type')).toContain('javascript')
    expect(await res.text()).toContain('PermissionRequest')
  })

  it('starts a filming take on the open trackers', async () => {
    const sent: HaloPush[] = []
    let open = 1
    http = createServer(takeHandler(m => { sent.push(m); return open }) as never)
    await new Promise<void>(r => http!.listen(0, '127.0.0.1', r))
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}/halo/take`
    expect(await (await fetch(base, { method: 'POST' })).json()).toEqual({ trackers: 1 })
    open = 0
    expect((await fetch(`${base}?script=tour`, { method: 'POST' })).status).toBe(503)
    expect(sent).toEqual([{ t: 'haloTake', script: undefined }, { t: 'haloTake', script: 'tour' }])
  })
})
