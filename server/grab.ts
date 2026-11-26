/**
 * Look and grab: point at an image on any web page with your head, hold the
 * touchpad, say where it goes ("use this logo for UnitedXR", "send this to
 * halobot"), and nod. The glasses have no camera; the laptop's head tracking
 * and a Chrome extension (extension/) find the image under the gaze dot.
 *
 *   POST /halo/grab/pick  extension → server: the image under the dot when the
 *                         hold ended { data (base64) | src, mime, page, title, alt, w, h }
 *   POST /halo/grab/plan  tracker → server: what Jeff said { said } →
 *                         { id, what, where, verb } for the confirm card, or { error }
 *   POST /halo/grab/do    tracker → server, after his nod or tap: { id } →
 *                         { ok, line } or { error }. Nothing is saved or sent before this.
 *
 * All three answer the laptop only (loopback). Destinations:
 *   telegram     the Halo bot posts the image in Jeff's own chat
 *                (TELEGRAM_OWNER_CHAT_ID, or the one id in TELEGRAM_ALLOWED_CHAT_IDS)
 *   conferences  HALO_CONFERENCES_REPO, a local clone: the image is committed on a
 *                NEW branch (halo/<name>) with git plumbing, so the checkout, its
 *                current branch and any uncommitted work are never touched, and
 *                nothing is pushed.
 *
 * Claude (HALO_MODEL) reads the sentence and the repo's existing image paths and
 * picks the destination, folder and file name; without a key a local parser
 * handles "for <name>" and "telegram / halobot / the bot".
 */
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, relative, resolve, sep } from 'node:path'
import Anthropic from '@anthropic-ai/sdk'
import { isLoopback } from './halo.ts'

export const GRAB_PICK_PATH = '/halo/grab/pick'
export const GRAB_PLAN_PATH = '/halo/grab/plan'
export const GRAB_DO_PATH = '/halo/grab/do'

/** A pick older than this is stale: the hold that made it is long over. */
export const PICK_MAX_AGE_MS = 30_000
/** The transcript can beat the extension's pick to the server: wait this long for it. */
export const PICK_WAIT_MS = 4000
/** A plan waits this long for its nod. */
const PLAN_MAX_AGE_MS = 120_000
const MAX_IMAGE = 8_000_000

const MIME_EXT: Record<string, string> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/svg+xml': '.svg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif',
}
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.svg', '.webp', '.gif', '.avif'])

export interface Pick {
  /** The hold it belongs to (the tracker's gaze seq). */
  seq?: number
  bytes: Uint8Array
  mime: string
  src: string
  page: string
  title: string
  alt: string
  at: number
}

export type Dest = 'telegram' | 'conferences'

export interface Plan {
  id: string
  dest: Dest
  /** "UnitedXR logo": what the card calls the image. */
  what: string
  /** "conferences · data/logos/unitedxr.png" or "Telegram · your chat". */
  where: string
  verb: 'save' | 'send'
  /** conferences: path inside the repo, and the branch it goes on. */
  path?: string
  branch?: string
  caption?: string
  pick: Pick
  at: number
}

/** What the model (or the local parser) made of the sentence. */
export interface Parsed {
  dest: Dest | 'unclear'
  what: string
  /** The conference or project the image is for ("UnitedXR"). */
  name?: string
  folder?: string
  filename?: string
  caption?: string
}

// ── Parsing the sentence ────────────────────────────────────────────────────

export const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 40)

/** Without Claude: "send ... to halobot / telegram / the bot / me" or "use this logo for UnitedXR". */
export function parseLocal(said: string): Parsed {
  const s = said.replace(/[‘’]/g, "'").trim()
  const kind = /\blogo\b/i.test(s) ? 'logo' : /\b(photo|picture|image|banner|icon)\b/i.exec(s)?.[1]?.toLowerCase() ?? 'image'
  if (/\b(telegram|halo ?bot|the bot|my phone|to me)\b/i.test(s)) return { dest: 'telegram', what: kind }
  const m = /\b(?:for|as|to)\s+(?:the\s+)?([A-Za-z0-9][\w&.+' -]{0,40}?)(?:\s+(?:logo|conference|folder|repo|event))?\s*[.!?]*$/i.exec(s)
  const name = m?.[1]?.trim()
  if (name && !/^(it|this|that|me|us|them)$/i.test(name)) return { dest: 'conferences', what: `${name} ${kind}`, name }
  return { dest: 'unclear', what: kind }
}

export const GRAB_SCHEMA = {
  type: 'object',
  properties: {
    dest: { type: 'string', enum: ['telegram', 'conferences', 'unclear'] },
    what: { type: 'string' },
    name: { type: 'string' },
    folder: { type: 'string' },
    filename: { type: 'string' },
    caption: { type: 'string' },
  },
  required: ['dest', 'what', 'name', 'folder', 'filename', 'caption'],
  additionalProperties: false,
} as const

export const GRAB_SYSTEM = `Jeff looked at an image on a web page through his smart glasses, held the touchpad and said where it should go. Decide where.

Destinations:
- "telegram": he wants it sent to himself through his Telegram bot (he says telegram, halobot, the bot, send it to me, my phone).
- "conferences": he wants it saved in his conferences repo, usually a conference or event logo ("use this logo for UnitedXR").
- "unclear": neither is clear from what he said.

Return JSON:
- dest: one of the three.
- what: what the image is, at most 30 characters, e.g. "UnitedXR logo".
- name: the conference or event it is for, as he said it, or "".
- folder: for conferences, the folder inside the repo where images like this already live, chosen ONLY from the folders listed; "" otherwise.
- filename: for conferences, a file name in the style of the files already in that folder, without extension, lowercase; "" otherwise.
- caption: for telegram, a short caption (at most 60 characters, e.g. the page title); "" otherwise.
Never invent a folder that is not listed.`

export function grabPrompt(said: string, pick: Pick, images: string[]): string {
  const lines = [
    `He said: ${said}`,
    `Page: ${pick.title || '(no title)'} ${pick.page}`.trim(),
    `Image: ${pick.alt ? `alt "${pick.alt.slice(0, 80)}", ` : ''}${pick.src.startsWith('data:') ? 'inline' : pick.src.slice(0, 160)}`,
  ]
  if (images.length) lines.push('Images already in the conferences repo (path from its root):', ...images.slice(0, 250))
  else lines.push('No conferences repo is configured.')
  return lines.join('\n')
}

export type Ask = (system: string, prompt: string) => Promise<unknown | { offline: true } | { error: string }>

const MODEL = process.env.HALO_MODEL || 'claude-opus-5-5'
let client: Anthropic | null = null

/** One structured call to Claude, in the same shape as /halo/assist. */
export const askClaude: Ask = async (system, prompt) => {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) return { offline: true }
  try {
    const msg = await (client ??= new Anthropic()).beta.messages.create({
      model: MODEL,
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: GRAB_SCHEMA } },
      system,
      messages: [{ role: 'user', content: prompt }],
    })
    if (msg.stop_reason === 'refusal') return { error: 'declined' }
    return JSON.parse(msg.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join(''))
  } catch (e) {
    if (e instanceof Anthropic.APIError) return { error: `Claude ${e.status ?? ''}`.trim() }
    return { error: String(e).slice(0, 80) }
  }
}

function cleanParsed(raw: unknown): Parsed | null {
  if (!raw || typeof raw !== 'object' || 'offline' in raw || 'error' in raw) return null
  const o = raw as Record<string, unknown>
  const s = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
  const dest = o.dest === 'telegram' || o.dest === 'conferences' ? o.dest : 'unclear'
  return { dest, what: s(o.what, 30) || 'image', name: s(o.name, 40) || undefined, folder: s(o.folder, 160) || undefined, filename: s(o.filename, 60) || undefined, caption: s(o.caption, 60) || undefined }
}

// ── The conferences repo ────────────────────────────────────────────────────

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.venv', 'venv', '__pycache__', '.next', '.cache', 'coverage'])

/** Image files in the repo (path from its root, forward slashes), so the model can match their folders and names. */
export function repoImages(root: string, max = 400): string[] {
  const out: string[] = []
  const walk = (dir: string, depth: number) => {
    if (out.length >= max || depth > 6) return
    let names: string[]
    try { names = readdirSync(dir).sort() } catch { return }
    for (const n of names) {
      if (out.length >= max) return
      const p = join(dir, n)
      let st
      try { st = statSync(p) } catch { continue }
      if (st.isDirectory()) { if (!SKIP_DIRS.has(n) && !n.startsWith('.')) walk(p, depth + 1) }
      else if (IMAGE_EXT.has(extname(n).toLowerCase())) out.push(relative(root, p).split(sep).join('/'))
    }
  }
  walk(root, 0)
  return out
}

/** A folder the model named, if it really is a folder inside the repo. */
export function safeFolder(root: string, folder: string | undefined): string | null {
  if (!folder) return null
  const f = folder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  if (!f || f.split('/').some(p => p === '..' || p === '.git')) return null
  const abs = resolve(root, f)
  if (!abs.startsWith(resolve(root) + sep)) return null
  try { return statSync(abs).isDirectory() ? f : null } catch { return null }
}

/** Without a usable folder from the model: where most existing logos live (or images, or the root). */
export function guessFolder(images: string[], name: string): string {
  const s = slug(name)
  const named = s && images.find(p => slug(p.split('/').pop()!.replace(/\.[^.]+$/, '')).includes(s))
  if (named) return named.split('/').slice(0, -1).join('/')
  const count = (list: string[]) => {
    const n = new Map<string, number>()
    for (const p of list) { const d = p.split('/').slice(0, -1).join('/'); n.set(d, (n.get(d) ?? 0) + 1) }
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0]
  }
  return count(images.filter(p => /logo/i.test(p))) ?? count(images) ?? ''
}

const git = (cwd: string, args: string[], input?: Uint8Array, env?: NodeJS.ProcessEnv) =>
  new Promise<string>((ok, fail) => {
    const p = execFile('git', args, { cwd, env: { ...process.env, ...env }, maxBuffer: 1 << 20, encoding: 'buffer' }, (e, out, err) => {
      if (e) fail(new Error(`git ${args[0]}: ${String(err || e.message).trim().split('\n')[0]}`))
      else ok(String(out).trim())
    })
    if (input) { p.stdin?.end(Buffer.from(input)) }
  })

/**
 * Commit one file on a new branch off HEAD without touching the working tree,
 * the index or the current branch (hash-object → a throwaway index →
 * write-tree → commit-tree → branch). Returns the branch it made.
 */
export async function commitOnBranch(root: string, path: string, bytes: Uint8Array, branch: string, message: string): Promise<string> {
  const head = await git(root, ['rev-parse', '--verify', 'HEAD'])
  let name = branch
  for (let i = 2; ; i++) {
    const exists = await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`]).then(() => true, () => false)
    if (!exists) break
    name = `${branch}-${i}`
  }
  const blob = await git(root, ['hash-object', '-w', '--stdin'], bytes)
  const index = join(await git(root, ['rev-parse', '--absolute-git-dir']), `halo-grab-${process.pid}-${Date.now()}.index`)
  const env = { GIT_INDEX_FILE: index }
  try {
    await git(root, ['read-tree', head], undefined, env)
    await git(root, ['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`], undefined, env)
    const tree = await git(root, ['write-tree'], undefined, env)
    const commit = await git(root, ['commit-tree', tree, '-p', head, '-m', message])
    await git(root, ['branch', name, commit])
  } finally {
    try { (await import('node:fs')).rmSync(index, { force: true }) } catch { /* gone */ }
  }
  return name
}

// ── Plans ───────────────────────────────────────────────────────────────────

export interface GrabEnv {
  repo?: string
  /** Sends the image to Jeff's own Telegram chat; null when the bot or his chat id is not set. */
  telegram: (() => ((bytes: Uint8Array, mime: string, filename: string, caption: string) => Promise<void>) | null)
  /** Why Telegram is unavailable, for the card. */
  telegramMissing: () => string
}

export function grabEnv(env: Record<string, string | undefined>, telegram: GrabEnv['telegram'], telegramMissing: GrabEnv['telegramMissing']): GrabEnv {
  const repo = env.HALO_CONFERENCES_REPO?.trim()
  return { repo: repo || undefined, telegram, telegramMissing }
}

export class Grabber {
  private pick: Pick | null = null
  /** The extension found no image for this hold. */
  private none: number | null = null
  private plans = new Map<string, Plan>()
  private n = 0
  private waiters: (() => void)[] = []

  constructor(private env: GrabEnv, private ask: Ask = askClaude, private now: () => number = Date.now, private log: (m: string) => void = () => {}, private waitMs = PICK_WAIT_MS) {}

  setPick(p: Omit<Pick, 'at'>) {
    this.pick = { ...p, at: this.now() }
    this.none = null
    this.log(`grab: picked ${p.mime} (${p.bytes.length} B) from ${p.page.slice(0, 60)}`)
    this.wake()
  }

  /** The extension looked and found nothing under the dot for hold `seq`. */
  setNone(seq: number) {
    this.none = seq
    if (this.pick?.seq !== undefined && this.pick.seq !== seq) this.pick = null
    this.wake()
  }

  private wake() { const w = this.waiters; this.waiters = []; for (const f of w) f() }

  get lastPick() { return this.pick }

  /** The pick for hold `seq`, waiting a little for the extension; any recent pick when no seq is given. */
  private async pickFor(seq: number | undefined): Promise<Pick | null> {
    const fresh = () => {
      const p = this.pick
      if (!p || this.now() - p.at > PICK_MAX_AGE_MS) return null
      return seq === undefined || p.seq === seq ? p : null
    }
    const end = Date.now() + this.waitMs
    while (!fresh() && (seq === undefined ? false : this.none !== seq) && Date.now() < end) {
      await new Promise<void>(ok => { const t = setTimeout(ok, Math.max(0, end - Date.now())); this.waiters.push(() => { clearTimeout(t); ok() }) })
    }
    return fresh()
  }

  /** What Jeff said → a plan for the confirm card. Nothing happens yet. */
  async plan(said: string, seq?: number): Promise<Omit<Plan, 'pick'> | { error: string }> {
    const pick = await this.pickFor(seq)
    if (!pick) return { error: 'no image under the dot' }
    const repo = this.env.repo && existsSync(this.env.repo) ? this.env.repo : undefined
    const images = repo ? repoImages(repo) : []
    const local = parseLocal(said)
    const parsed = cleanParsed(await this.ask(GRAB_SYSTEM, grabPrompt(said, pick, images))) ?? local
    const dest = parsed.dest === 'unclear' ? local.dest : parsed.dest
    if (dest === 'unclear') return { error: 'say "for <conference>" or "to halobot"' }
    const what = parsed.what || local.what
    const id = `g${++this.n}`
    let plan: Plan
    if (dest === 'telegram') {
      if (!this.env.telegram()) return { error: this.env.telegramMissing() }
      plan = { id, dest, what, where: 'Telegram · your chat', verb: 'send', caption: parsed.caption || pick.title.slice(0, 60), pick, at: this.now() }
    } else {
      if (!this.env.repo) return { error: 'set HALO_CONFERENCES_REPO first' }
      if (!repo) return { error: 'HALO_CONFERENCES_REPO not found' }
      const name = parsed.name || local.name || what
      const folder = safeFolder(repo, parsed.folder) ?? guessFolder(images, name)
      const ext = MIME_EXT[pick.mime] ?? (extname(new URL(pick.src, 'http://x').pathname).toLowerCase() || '.png')
      const base = slug(parsed.filename || `${name}${/logo/i.test(what) && !/logo/i.test(name) ? '-logo' : ''}`) || 'image'
      const path = [folder, `${base}${ext}`].filter(Boolean).join('/')
      plan = { id, dest, what, where: `conferences · ${path}`, verb: 'save', path, branch: `halo/${slug(name) || base}`, pick, at: this.now() }
    }
    this.plans.set(id, plan)
    const { pick: _drop, ...card } = plan
    return card
  }

  /** Jeff nodded or tapped: do it. */
  async do(id: string): Promise<{ ok: true; line: string } | { error: string }> {
    const plan = this.plans.get(id)
    this.plans.delete(id)
    if (!plan || this.now() - plan.at > PLAN_MAX_AGE_MS) return { error: 'that grab expired' }
    try {
      if (plan.dest === 'telegram') {
        const send = this.env.telegram()
        if (!send) return { error: this.env.telegramMissing() }
        const ext = MIME_EXT[plan.pick.mime] ?? '.png'
        await send(plan.pick.bytes, plan.pick.mime, `${slug(plan.what) || 'image'}${ext}`, plan.caption ?? '')
        this.log(`grab: sent ${plan.what} to Telegram`)
        return { ok: true, line: 'sent to your Telegram' }
      }
      const branch = await commitOnBranch(this.env.repo!, plan.path!, plan.pick.bytes, plan.branch!, `Add ${plan.what} (grabbed with Halo)\n\nFrom ${plan.pick.page || plan.pick.src}`)
      this.log(`grab: committed ${plan.path} on ${branch} in ${this.env.repo}`)
      return { ok: true, line: `saved on branch ${branch}` }
    } catch (e) {
      return { error: String(e instanceof Error ? e.message : e).slice(0, 80) }
    }
  }

  /** Jeff shook his head or tapped cancel. */
  drop(id: string) { this.plans.delete(id) }
}

// ── HTTP ────────────────────────────────────────────────────────────────────

function readBody(req: IncomingMessage, max: number): Promise<string | null> {
  return new Promise(ok => {
    const chunks: Buffer[] = []
    let n = 0
    req.on('data', (c: Buffer) => { n += c.length; if (n <= max) chunks.push(c) })
    req.on('end', () => ok(n > max ? null : Buffer.concat(chunks).toString('utf8')))
    req.on('error', () => ok(null))
  })
}

function reply(res: ServerResponse, code: number, body: unknown) {
  res.statusCode = code
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** Fetch an http(s) image the extension could not read itself. */
export async function fetchImage(src: string, http: typeof fetch = fetch): Promise<{ bytes: Uint8Array; mime: string } | { error: string }> {
  let u: URL
  try { u = new URL(src) } catch { return { error: 'bad image address' } }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { error: 'image address must be http(s)' }
  const res = await http(u, { signal: AbortSignal.timeout(10_000), redirect: 'follow' }).catch(e => ({ error: String(e).slice(0, 60) }))
  if ('error' in res) return res
  if (!res.ok) return { error: `image ${res.status}` }
  const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (!mime.startsWith('image/')) return { error: `not an image (${mime || 'no type'})` }
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (bytes.length > MAX_IMAGE) return { error: 'image too large' }
  return { bytes, mime }
}

/** No Origin (curl, tests), the tracker's own origin, or a browser extension. */
export function grabOriginOk(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true
  if (/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return true
  try { return new URL(origin).host === host } catch { return false }
}

export function grabHandlers(g: Grabber, http: typeof fetch = fetch) {
  const guard = (fn: (body: Record<string, unknown>, res: ServerResponse) => Promise<void> | void, max = 20_000) =>
    async (req: IncomingMessage, res: ServerResponse) => {
      if (req.method !== 'POST') return reply(res, 405, { error: 'POST' })
      if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'laptop only' })
      // A web page open on the laptop is also loopback. JSON only (so a page
      // can't send a "simple" cross-site POST) and only from the tracker's own
      // origin or the extension: no page can confirm a grab for Jeff.
      if (!(req.headers['content-type'] ?? '').startsWith('application/json')) return reply(res, 415, { error: 'JSON body required' })
      if (!grabOriginOk(req.headers.origin, req.headers.host)) return reply(res, 403, { error: 'not from this page' })
      const raw = await readBody(req, max)
      if (raw === null) return reply(res, 413, { error: 'too large' })
      let body: unknown
      try { body = JSON.parse(raw) } catch { return reply(res, 400, { error: 'JSON body required' }) }
      if (!body || typeof body !== 'object') return reply(res, 400, { error: 'JSON body required' })
      await fn(body as Record<string, unknown>, res)
    }
  return {
    pick: guard(async (b, res) => {
      const seq = typeof b.seq === 'number' && Number.isFinite(b.seq) ? b.seq : undefined
      if (b.none === true) { if (seq !== undefined) g.setNone(seq); return reply(res, 200, { ok: true }) }
      const src = str(b.src, 4000)
      let bytes: Uint8Array | null = null
      let mime = str(b.mime, 60).toLowerCase()
      if (typeof b.data === 'string' && b.data) bytes = new Uint8Array(Buffer.from(b.data, 'base64'))
      else if (src.startsWith('data:')) {
        const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(src)
        if (m) { mime = m[1].toLowerCase(); bytes = new Uint8Array(m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]))) }
      } else if (src) {
        const f = await fetchImage(src, http)
        if ('error' in f) return reply(res, 422, f)
        bytes = f.bytes; mime = f.mime
      }
      if (!bytes?.length) return reply(res, 400, { error: 'no image' })
      if (bytes.length > MAX_IMAGE) return reply(res, 413, { error: 'image too large' })
      if (!mime.startsWith('image/')) return reply(res, 415, { error: 'not an image' })
      g.setPick({ seq, bytes, mime, src: src.startsWith('data:') ? 'data:' : src, page: str(b.page, 500), title: str(b.title, 120), alt: str(b.alt, 120) })
      reply(res, 200, { ok: true, bytes: bytes.length })
    }, MAX_IMAGE * 1.4),
    plan: guard(async (b, res) => {
      const said = str(b.said, 300)
      if (!said) return reply(res, 400, { error: 'said is required' })
      const p = await g.plan(said, typeof b.seq === 'number' ? b.seq : undefined)
      reply(res, 'error' in p ? 422 : 200, p)
    }),
    do: guard(async (b, res) => {
      const id = str(b.id, 20)
      if (b.cancel === true) { g.drop(id); return reply(res, 200, { ok: true, line: 'cancelled' }) }
      const r = await g.do(id)
      reply(res, 'error' in r ? 422 : 200, r)
    }),
  }
}
