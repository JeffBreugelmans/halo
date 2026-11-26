import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { Grabber, commitOnBranch, grabHandlers, grabOriginOk, guessFolder, parseLocal, repoImages, safeFolder, slug, type Ask, type GrabEnv } from './grab'

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])
const offline: Ask = async () => ({ offline: true })
const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

/** A throwaway conferences repo: logos in data/logos, one commit, a dirty file. */
function fakeRepo() {
  const root = mkdtempSync(join(tmpdir(), 'halo-conf-'))
  dirs.push(root)
  sh(root, 'init', '-q', '-b', 'main')
  sh(root, 'config', 'user.name', 'Test')
  sh(root, 'config', 'user.email', 'test@example.invalid')
  mkdirSync(join(root, 'data', 'logos'), { recursive: true })
  mkdirSync(join(root, 'site', 'img'), { recursive: true })
  writeFileSync(join(root, 'data', 'logos', 'awe-usa.png'), 'a')
  writeFileSync(join(root, 'data', 'logos', 'fosdem.svg'), 'b')
  writeFileSync(join(root, 'site', 'img', 'hero.jpg'), 'c')
  writeFileSync(join(root, 'README.md'), 'conferences\n')
  sh(root, 'add', '-A')
  sh(root, 'commit', '-q', '-m', 'init')
  writeFileSync(join(root, 'README.md'), 'work in progress\n') // uncommitted, must survive
  return root
}

function grabber(env: Partial<GrabEnv> = {}, ask: Ask = offline) {
  const sent: { mime: string; name: string; caption: string; n: number }[] = []
  const g = new Grabber({
    telegram: () => async (bytes, mime, name, caption) => { sent.push({ mime, name, caption, n: bytes.length }) },
    telegramMissing: () => 'set TELEGRAM_BOT_TOKEN',
    ...env,
  }, ask, Date.now, () => {}, 50)
  return { g, sent }
}
const pick = (seq?: number) => ({ seq, bytes: PNG, mime: 'image/png', src: 'https://unitedxr.eu/logo.png', page: 'https://unitedxr.eu/', title: 'UnitedXR Europe', alt: 'UnitedXR' })

describe('look and grab: parsing the sentence without Claude', () => {
  it('telegram, conferences or unclear', () => {
    expect(parseLocal('Send this logo to halobot')).toMatchObject({ dest: 'telegram', what: 'logo' })
    expect(parseLocal('send it to Telegram please')).toMatchObject({ dest: 'telegram' })
    expect(parseLocal('Use this logo for UnitedXR.')).toEqual({ dest: 'conferences', what: 'UnitedXR logo', name: 'UnitedXR' })
    expect(parseLocal('save this image for AWE USA')).toMatchObject({ dest: 'conferences', name: 'AWE USA', what: 'AWE USA image' })
    expect(parseLocal('nice one').dest).toBe('unclear')
    expect(parseLocal('use it for this').dest).toBe('unclear')
  })

  it('slugs file and branch names', () => {
    expect(slug('UnitedXR Europe 2026!')).toBe('unitedxr-europe-2026')
    expect(slug('AWE  USA')).toBe('awe-usa')
  })
})

describe('look and grab: the conferences repo', () => {
  it('lists its images and keeps folders inside it', () => {
    const root = fakeRepo()
    expect(repoImages(root)).toEqual(['data/logos/awe-usa.png', 'data/logos/fosdem.svg', 'site/img/hero.jpg'])
    expect(safeFolder(root, 'data/logos/')).toBe('data/logos')
    expect(safeFolder(root, '../etc')).toBeNull()
    expect(safeFolder(root, 'data/../../x')).toBeNull()
    expect(safeFolder(root, '.git')).toBeNull()
    expect(safeFolder(root, 'nope')).toBeNull()
    expect(guessFolder(repoImages(root), 'UnitedXR')).toBe('data/logos')
  })

  it('commits on a new branch and leaves the checkout, its branch and uncommitted work alone', async () => {
    const root = fakeRepo()
    const head = sh(root, 'rev-parse', 'HEAD')
    const status = sh(root, 'status', '--porcelain')
    const b1 = await commitOnBranch(root, 'data/logos/unitedxr.png', PNG, 'halo/unitedxr', 'Add UnitedXR logo')
    const b2 = await commitOnBranch(root, 'data/logos/unitedxr.png', PNG, 'halo/unitedxr', 'again')
    expect([b1, b2]).toEqual(['halo/unitedxr', 'halo/unitedxr-2'])
    expect(sh(root, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main')
    expect(sh(root, 'rev-parse', 'HEAD')).toBe(head)
    expect(sh(root, 'status', '--porcelain')).toBe(status)
    expect(readFileSync(join(root, 'README.md'), 'utf8')).toBe('work in progress\n')
    expect(sh(root, 'show', '--name-only', '--format=%s', 'halo/unitedxr')).toBe('Add UnitedXR logo\n\ndata/logos/unitedxr.png')
    expect(execFileSync('git', ['show', 'halo/unitedxr:data/logos/unitedxr.png'], { cwd: root }).equals(Buffer.from(PNG))).toBe(true)
    expect(sh(root, 'ls-tree', '-r', '--name-only', 'halo/unitedxr').split('\n')).toContain('data/logos/fosdem.svg')
  })
})

describe('look and grab: plans', () => {
  it('telegram: a card, then the bot sends the image only after do()', async () => {
    const { g, sent } = grabber()
    g.setPick(pick(4))
    const card = await g.plan('send this logo to halobot', 4)
    expect(card).toMatchObject({ what: 'logo', where: 'Telegram · your chat', verb: 'send' })
    expect(sent).toEqual([])
    expect(await g.do((card as { id: string }).id)).toEqual({ ok: true, line: 'sent to your Telegram' })
    expect(sent).toEqual([{ mime: 'image/png', name: 'logo.png', caption: 'UnitedXR Europe', n: PNG.length }])
    // A plan runs once.
    expect(await g.do((card as { id: string }).id)).toEqual({ error: 'that grab expired' })
  })

  it("says what's missing: no bot, no repo, no image, no destination", async () => {
    const a = grabber({ telegram: () => null, telegramMissing: () => 'set TELEGRAM_OWNER_CHAT_ID' })
    a.g.setPick(pick())
    expect(await a.g.plan('send it to halobot')).toEqual({ error: 'set TELEGRAM_OWNER_CHAT_ID' })
    expect(await a.g.plan('use this logo for UnitedXR')).toEqual({ error: 'set HALO_CONFERENCES_REPO first' })
    expect(await grabber({ repo: '/no/such/dir' }).g.plan('x for UnitedXR')).toEqual({ error: 'no image under the dot' })
    const b = grabber({ repo: '/no/such/dir' })
    b.g.setPick(pick())
    expect(await b.g.plan('use this logo for UnitedXR')).toEqual({ error: 'HALO_CONFERENCES_REPO not found' })
    expect(await b.g.plan('lovely')).toEqual({ error: 'say "for <conference>" or "to halobot"' })
  })

  it('conferences: the model picks folder and name, a made-up folder falls back to where logos live', async () => {
    const root = fakeRepo()
    const prompts: string[] = []
    const ask: Ask = async (_s, p) => { prompts.push(p); return { dest: 'conferences', what: 'UnitedXR logo', name: 'UnitedXR', folder: 'data/logos', filename: 'unitedxr-europe', caption: '' } }
    const { g } = grabber({ repo: root }, ask)
    g.setPick(pick(9))
    const card = await g.plan('use this logo for UnitedXR', 9) as { id: string; where: string; branch: string }
    expect(prompts[0]).toContain('data/logos/fosdem.svg')
    expect(card).toMatchObject({ where: 'conferences · data/logos/unitedxr-europe.png', verb: 'save', branch: 'halo/unitedxr' })
    expect(sh(root, 'branch', '--list', 'halo/*')).toBe('')
    expect(await g.do(card.id)).toEqual({ ok: true, line: 'saved on branch halo/unitedxr' })
    expect(sh(root, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main')

    const bad: Ask = async () => ({ dest: 'conferences', what: 'logo', name: 'UnitedXR', folder: '../../tmp', filename: '', caption: '' })
    const h = grabber({ repo: root }, bad)
    h.g.setPick(pick())
    expect(await h.g.plan('use this logo for UnitedXR')).toMatchObject({ where: 'conferences · data/logos/unitedxr-logo.png' })
  })

  it('waits for the pick of the same hold, and gives up at once when the extension found nothing', async () => {
    const { g } = grabber()
    g.setPick(pick(1)) // an older hold's pick
    const p = g.plan('send it to halobot', 2)
    setTimeout(() => g.setPick(pick(2)), 10)
    expect(await p).toMatchObject({ verb: 'send' })

    const t0 = Date.now()
    const q = g.plan('send it to halobot', 3)
    g.setNone(3)
    expect(await q).toEqual({ error: 'no image under the dot' })
    expect(Date.now() - t0).toBeLessThan(40)
  })
})

// ── HTTP guards ───────────────────────────────────────────────────────────

function call(handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>, body: unknown, over: { type?: string; origin?: string; addr?: string; method?: string } = {}) {
  const req = Readable.from([Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]) as unknown as IncomingMessage
  Object.assign(req, {
    method: over.method ?? 'POST',
    socket: { remoteAddress: over.addr ?? '127.0.0.1' },
    headers: { 'content-type': over.type ?? 'application/json', host: 'localhost:4173', ...(over.origin ? { origin: over.origin } : {}) },
  })
  return new Promise<{ code: number; body: Record<string, unknown> }>(ok => {
    const res = { statusCode: 0, setHeader() {}, end(s: string) { ok({ code: res.statusCode, body: JSON.parse(s) }) } }
    void handler(req, res as unknown as ServerResponse)
  })
}

describe('look and grab: HTTP', () => {
  it('only the tracker page or the extension, on the laptop, with JSON', async () => {
    const { g } = grabber()
    const h = grabHandlers(g)
    const png = Buffer.from(PNG).toString('base64')
    expect((await call(h.pick, { data: png, mime: 'image/png' }, { addr: '192.168.1.5' })).code).toBe(403)
    expect((await call(h.pick, { data: png, mime: 'image/png' }, { type: 'text/plain' })).code).toBe(415)
    expect((await call(h.pick, { data: png, mime: 'image/png' }, { origin: 'https://evil.example' })).code).toBe(403)
    expect((await call(h.do, { id: 'g1' }, { origin: 'http://localhost:4174' })).code).toBe(403)
    expect((await call(h.pick, {}, { method: 'GET' })).code).toBe(405)
    expect(await call(h.pick, { seq: 5, data: png, mime: 'image/png', page: 'p' }, { origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop' })).toEqual({ code: 200, body: { ok: true, bytes: PNG.length } })
    expect(g.lastPick).toMatchObject({ seq: 5, mime: 'image/png', page: 'p' })
    expect(grabOriginOk(undefined, 'x')).toBe(true)
    expect(grabOriginOk('http://localhost:4173', 'localhost:4173')).toBe(true)
  })

  it('takes inline SVG as a data: URL, refuses non-images, plans and cancels', async () => {
    const { g, sent } = grabber()
    const h = grabHandlers(g)
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')}`
    expect((await call(h.pick, { seq: 1, src: svg })).code).toBe(200)
    expect(g.lastPick).toMatchObject({ mime: 'image/svg+xml', src: 'data:' })
    expect((await call(h.pick, { src: 'data:text/html,<b>x</b>' })).code).toBe(415)
    expect((await call(h.pick, { src: 'file:///etc/passwd' })).code).toBe(422)
    expect((await call(h.plan, {})).code).toBe(400)
    const plan = await call(h.plan, { said: 'send it to halobot', seq: 1 })
    expect(plan).toMatchObject({ code: 200, body: { verb: 'send' } })
    expect(await call(h.do, { id: plan.body.id, cancel: true })).toEqual({ code: 200, body: { ok: true, line: 'cancelled' } })
    expect((await call(h.do, { id: plan.body.id })).code).toBe(422)
    expect(sent).toEqual([])
  })

  it('fetches an http(s) image the extension could not read', async () => {
    const { g } = grabber()
    const http = (async () => new Response(PNG, { headers: { 'content-type': 'image/png' } })) as unknown as typeof fetch
    const html = (async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch
    expect((await call(grabHandlers(g, http).pick, { src: 'https://example.com/a.png' })).code).toBe(200)
    expect(g.lastPick?.bytes.length).toBe(PNG.length)
    expect((await call(grabHandlers(g, html).pick, { src: 'https://example.com/a' })).body).toEqual({ error: 'not an image (text/html)' })
  })
})
