import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { accessMiddleware, originOk, webOrigins } from './access'
import { CODE_ALPHABET, CODE_TTL_MS, Pairing, WRONG_GLOBAL, WRONG_PER_ADDR, WRONG_WINDOW_MS, addrKind, clientAddr, isToken, normalizeCode, pairingMode, spacedCode } from './pairing'
import { attachRelay } from './relay'

describe('pairing codes', () => {
  it('6 symbols from an alphabet with no 0/O or 1/I', () => {
    expect(CODE_ALPHABET).toHaveLength(32)
    expect(CODE_ALPHABET).not.toMatch(/[0O1I]/)
    const p = new Pairing()
    for (let i = 0; i < 50; i++) expect(p.issue({}).code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/)
    expect(normalizeCode(' k7q-4pm ')).toBe('K7Q4PM')
    expect(normalizeCode('K7Q 4PM')).toBe('K7Q4PM')
    expect(normalizeCode('K7Q4P0')).toBeNull()
    expect(normalizeCode('K7Q4')).toBeNull()
    expect(normalizeCode(42)).toBeNull()
    expect(spacedCode('K7Q4PM')).toBe('K7Q 4PM')
    expect(pairingMode('on')).toBe('on')
    expect(pairingMode(undefined)).toBe('auto')
    expect(pairingMode('off')).toBe('auto')
  })

  it('works once, and only for 10 minutes', () => {
    let t = 0
    const p = new Pairing(() => t)
    const glasses = {}
    const { code } = p.issue(glasses)
    const r = p.claim(code.toLowerCase(), 'a')
    expect(r).toMatchObject({ ok: true, holder: glasses })
    expect(isToken((r as { token: string }).token)).toBe(true)
    expect(p.claim(code, 'a')).toEqual({ ok: false, error: 'no glasses are showing that code' })
    const late = p.issue(glasses).code
    t += CODE_TTL_MS
    expect(p.claim(late, 'b')).toEqual({ ok: false, error: 'that code expired, the glasses show a new one' })
  })

  it('a new code replaces the old one', () => {
    const p = new Pairing()
    const g = {}
    const a = p.issue(g).code
    const b = p.issue(g).code
    expect(p.codeOf(g)).toBe(b)
    expect(p.claim(a, 'x').ok).toBe(a === b)
    p.release(g)
    expect(p.claim(b, 'x').ok).toBe(false)
  })

  it('locks out an address after 5 wrong codes, even with the right one, and everyone after 50', () => {
    let t = 0
    const p = new Pairing(() => t)
    const { code } = p.issue({})
    for (let i = 0; i < WRONG_PER_ADDR; i++) expect(p.claim('AAAAAA', 'evil').ok).toBe(false)
    expect(p.claim(code, 'evil')).toEqual({ ok: false, error: 'too many wrong codes, try again in 10 min' })
    // Another address is not locked out by it.
    expect(p.claim(code, 'jeff').ok).toBe(true)
    t += WRONG_WINDOW_MS + 1
    expect(p.lockedFor('evil')).toBe(0)

    const q = new Pairing(() => t)
    const c2 = q.issue({}).code
    for (let i = 0; i < WRONG_GLOBAL; i++) q.claim('AAAAAA', `addr${i % 10}-${i}`)
    expect(q.claim(c2, 'fresh').ok).toBe(false)
  })

  it('tells the laptop, the LAN and Tailscale, and anything through a tunnel', () => {
    expect(addrKind('127.0.0.1')).toBe('laptop')
    expect(addrKind('::1')).toBe('laptop')
    expect(addrKind('::ffff:127.0.0.1')).toBe('laptop')
    expect(addrKind('127.0.0.1', { 'cf-connecting-ip': '203.0.113.9' })).toBe('public')
    expect(addrKind('127.0.0.1', { 'x-forwarded-for': '203.0.113.9' })).toBe('public')
    expect(addrKind('192.168.68.83')).toBe('private')
    expect(addrKind('10.1.2.3')).toBe('private')
    expect(addrKind('172.20.0.1')).toBe('private')
    expect(addrKind('100.101.102.103')).toBe('private')
    expect(addrKind('fd7a:115c:a1e0::1')).toBe('private')
    expect(addrKind('203.0.113.9')).toBe('public')
    expect(addrKind('172.40.0.1')).toBe('public')
    expect(addrKind(undefined)).toBe('public')
  })
})

describe('wrong codes are counted per visitor', () => {
  it("through a tunnel, by the address the tunnel passes on, not the tunnel's own", () => {
    expect(clientAddr('127.0.0.1', { 'cf-connecting-ip': '203.0.113.7' })).toBe('203.0.113.7')
    expect(clientAddr('127.0.0.1', { 'x-forwarded-for': '198.51.100.2, 10.0.0.1' })).toBe('198.51.100.2')
    expect(clientAddr('::ffff:192.168.1.5', {})).toBe('192.168.1.5')
    expect(clientAddr(undefined, undefined)).toBe('?')
  })
})

describe('who may call the server', () => {
  it('origins: this server, the hosted page, an extension; nothing else', () => {
    const o = webOrigins({})
    expect(o).toContain('https://jeffxr.com')
    expect(webOrigins({ HALO_WEB_ORIGINS: 'https://a.example/, nope, http://localhost:5000' })).toEqual(['https://a.example', 'http://localhost:5000'])
    expect(originOk(undefined, 'localhost:4173', o)).toBe(true)
    expect(originOk('http://localhost:4173', 'localhost:4173', o)).toBe(true)
    expect(originOk('https://jeffxr.com', 'localhost:4173', o)).toBe(true)
    expect(originOk('chrome-extension://abcdefghijklmnopabcdefghijklmnop', 'localhost:4173', o)).toBe(true)
    expect(originOk('https://evil.example', 'localhost:4173', o)).toBe(false)
    expect(originOk('http://localhost:4174', 'localhost:4173', o)).toBe(false)
  })

  it('no /halo or /notify through a tunnel; CORS and the local network preflight for the hosted page', () => {
    const mw = accessMiddleware(() => ['https://jeffxr.com'])
    const run = (url: string, headers: Record<string, string>, method = 'POST', ip = '127.0.0.1') => {
      const h: Record<string, string> = {}
      const res = { statusCode: 200, body: '', setHeader(k: string, v: string) { h[k] = v }, end(b?: string) { res.body = b ?? '' } }
      let passed = false
      mw({ url, method, headers, socket: { remoteAddress: ip } } as never, res as never, () => { passed = true })
      return { passed, code: res.statusCode, h }
    }
    expect(run('/halo/assist', { 'cf-connecting-ip': '1.2.3.4' })).toMatchObject({ passed: false, code: 403 })
    expect(run('/notify?text=x', {}, 'GET', '203.0.113.5')).toMatchObject({ passed: false, code: 403 })
    expect(run('/relay?role=glasses', { 'x-forwarded-for': '1.2.3.4' }).passed).toBe(true)
    expect(run('/tracker.html', { 'x-forwarded-for': '1.2.3.4' }).passed).toBe(true)
    expect(run('/halo/stt', {}, 'POST', '100.80.1.2').passed).toBe(true)
    const pre = run('/halo/assist', { origin: 'https://jeffxr.com' }, 'OPTIONS')
    expect(pre).toMatchObject({ passed: false, code: 204 })
    expect(pre.h['Access-Control-Allow-Origin']).toBe('https://jeffxr.com')
    expect(pre.h['Access-Control-Allow-Private-Network']).toBe('true')
    const other = run('/halo/assist', { origin: 'https://evil.example' })
    expect(other.passed).toBe(true)
    expect(other.h['Access-Control-Allow-Origin']).toBeUndefined()
  })
})

// ── The relay, paired ──────────────────────────────────────────────────────

let http: Server | null = null
afterEach(() => new Promise<void>(r => (http ? http.close(() => r()) : r())))

type Msg = { t: string; [k: string]: unknown }
interface Peer { ws: WebSocket; inbox: Msg[]; last(t: string): Msg | undefined }

function connect(port: number, role: string, opts: { session?: string; from?: string } = {}): Promise<Peer> {
  return new Promise((resolve, reject) => {
    const q = opts.session ? `&session=${opts.session}` : ''
    // A tunnel or proxy marks a visitor with X-Forwarded-For: that is how a "remote" client is simulated here.
    const ws = new WebSocket(`ws://127.0.0.1:${port}/relay?role=${role}${q}`, { headers: opts.from ? { 'x-forwarded-for': opts.from } : {} })
    const inbox: Msg[] = []
    ws.on('message', d => inbox.push(JSON.parse(d.toString())))
    ws.on('open', () => resolve({ ws, inbox, last: t => [...inbox].reverse().find(m => m.t === t) }))
    ws.on('error', reject)
  })
}
const until = async (cond: () => boolean) => {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise(r => setTimeout(r, 10))
}
async function start(mode: 'auto' | 'on') {
  http = createServer()
  const relay = attachRelay(http, () => {}, { mode })
  await new Promise<void>(r => http!.listen(0, '127.0.0.1', r))
  return { relay, port: (http.address() as AddressInfo).port }
}
const frame = (text: string) => JSON.stringify({ t: 'frame', seq: 1, text })
const frames = (p: Peer) => p.inbox.filter(m => m.t === 'frame').map(m => m.text)

async function pair(tracker: Peer, glasses: Peer) {
  await until(() => !!glasses.last('pairCode'))
  tracker.ws.send(JSON.stringify({ t: 'pair', code: glasses.last('pairCode')!.code }))
  await until(() => !!tracker.last('paired') && !!glasses.last('paired'))
  return tracker.last('paired')!.token as string
}

describe('relay pairing', () => {
  it('auto: the laptop and the LAN need no code; a visitor from the internet gets one', async () => {
    const { port } = await start('auto')
    const tracker = await connect(port, 'tracker')
    const glasses = await connect(port, 'glasses')
    const visitor = await connect(port, 'glasses', { from: '203.0.113.7' })
    await until(() => !!visitor.last('pairCode') && !!glasses.last('pairState'))
    expect(tracker.last('pairState')).toMatchObject({ state: 'home', mode: 'auto' })
    expect(glasses.last('pairState')).toMatchObject({ state: 'home' })
    expect(glasses.last('pairCode')).toBeUndefined()
    expect(visitor.last('pairState')).toMatchObject({ state: 'unpaired' })
    tracker.ws.send(frame('for jeff'))
    await until(() => frames(glasses).length > 0)
    await new Promise(r => setTimeout(r, 30))
    expect(frames(visitor)).toEqual([])
    for (const p of [tracker, glasses, visitor]) p.ws.close()
  })

  it('on: a code pairs one laptop with one pair of glasses, and two pairs never hear each other', async () => {
    const { relay, port } = await start('on')
    const t1 = await connect(port, 'tracker')
    const g1 = await connect(port, 'glasses', { from: '198.51.100.1' })
    const t2 = await connect(port, 'tracker', { from: '198.51.100.2' })
    const g2 = await connect(port, 'glasses', { from: '198.51.100.3' })
    // Unpaired: nothing gets through.
    t1.ws.send(frame('too early'))
    await new Promise(r => setTimeout(r, 30))
    expect(frames(g1)).toEqual([])
    const k1 = await pair(t1, g1)
    const k2 = await pair(t2, g2)
    expect(k1).not.toBe(k2)
    t1.ws.send(frame('one'))
    t2.ws.send(frame('two'))
    g2.ws.send(JSON.stringify({ t: 'input', kind: 'click' }))
    await until(() => frames(g1).length > 0 && frames(g2).length > 0 && t2.inbox.some(m => m.t === 'input'))
    await new Promise(r => setTimeout(r, 30))
    expect(frames(g1)).toEqual(['one'])
    expect(frames(g2)).toEqual(['two'])
    expect(t1.inbox.some(m => m.t === 'input')).toBe(false)
    expect(t1.last('peers')).toMatchObject({ tracker: 1, glasses: 1 })
    // Server pushes (Telegram, Discord, Claude Code) reach the laptop's own tracker only.
    expect(relay.sendTo('tracker', { t: 'haloItem', item: { id: 'x' } })).toBe(1)
    await until(() => !!t1.last('haloItem'))
    await new Promise(r => setTimeout(r, 30))
    expect(t2.last('haloItem')).toBeUndefined()
    expect(relay.count('tracker')).toBe(1)
    for (const p of [t1, g1, t2, g2]) p.ws.close()
  })

  it('the code is shown once: a second laptop cannot reuse it, and a wrong code is refused', async () => {
    const { port } = await start('on')
    const g = await connect(port, 'glasses', { from: '198.51.100.1' })
    const t = await connect(port, 'tracker')
    const other = await connect(port, 'tracker', { from: '198.51.100.9' })
    await until(() => !!g.last('pairCode'))
    const code = g.last('pairCode')!.code as string
    other.ws.send(JSON.stringify({ t: 'pair', code: 'ZZZZZZ' === code ? 'YYYYYY' : 'ZZZZZZ' }))
    await until(() => !!other.last('pairError'))
    expect(other.last('pairError')).toEqual({ t: 'pairError', error: 'no glasses are showing that code' })
    await pair(t, g)
    other.ws.send(JSON.stringify({ t: 'pair', code }))
    await until(() => other.inbox.filter(m => m.t === 'pairError').length === 2)
    expect(other.last('paired')).toBeUndefined()
    // Glasses can't pair themselves.
    g.ws.send(JSON.stringify({ t: 'pair', code }))
    await until(() => !!g.last('pairError'))
    expect(g.last('pairError')!.error).toBe('enter the code on the laptop page')
    for (const p of [g, t, other]) p.ws.close()
  })

  it('a token reconnects to the same session; unpair revokes it and the glasses get a new code', async () => {
    const { port } = await start('on')
    const t = await connect(port, 'tracker')
    const g = await connect(port, 'glasses', { from: '198.51.100.1' })
    const token = await pair(t, g)
    t.ws.close(); g.ws.close()
    const t2 = await connect(port, 'tracker', { session: token })
    const g2 = await connect(port, 'glasses', { session: token, from: '198.51.100.1' })
    await until(() => !!g2.last('pairState'))
    expect(g2.last('pairState')).toMatchObject({ state: 'paired' })
    t2.ws.send(frame('back again'))
    await until(() => frames(g2).length > 0)
    expect(frames(g2)).toEqual(['back again'])
    g2.ws.send(JSON.stringify({ t: 'unpair' }))
    await until(() => !!t2.last('unpaired') && !!g2.last('pairCode'))
    expect(t2.last('pairState')).toMatchObject({ state: 'unpaired' })
    t2.ws.send(frame('after unpair'))
    await new Promise(r => setTimeout(r, 30))
    expect(frames(g2)).toEqual(['back again'])
    // The revoked token no longer gets anyone in.
    const g3 = await connect(port, 'glasses', { session: token, from: '198.51.100.1' })
    await until(() => !!g3.last('pairCode'))
    expect(g3.inbox.map(m => m.t)).toContain('unpaired')
    for (const p of [t2, g2, g3]) p.ws.close()
  })

  it("the extension and the capture page follow the laptop's tracker into its paired session", async () => {
    const { port } = await start('on')
    const t = await connect(port, 'tracker')
    const g = await connect(port, 'glasses', { from: '198.51.100.1' })
    const pointer = await connect(port, 'pointer')
    const viewer = await connect(port, 'viewer')
    const outsider = await connect(port, 'viewer', { from: '198.51.100.50' })
    await pair(t, g)
    t.ws.send(JSON.stringify({ t: 'gaze', u: 0.5, v: 0.5, holding: true, seq: 1 }))
    t.ws.send(frame('shown to the viewer'))
    await until(() => pointer.inbox.some(m => m.t === 'gaze') && frames(viewer).length > 0)
    await new Promise(r => setTimeout(r, 30))
    expect(frames(viewer)).toEqual(['shown to the viewer'])
    expect(frames(outsider)).toEqual([])
    expect(g.inbox.some(m => m.t === 'gaze')).toBe(false)
    for (const p of [t, g, pointer, viewer, outsider]) p.ws.close()
  })
})
