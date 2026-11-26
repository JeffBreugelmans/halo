/**
 * Halo endpoints on the dev server. The API keys stay here, on the laptop:
 * neither page ever sees them (Even Hub rule: route API calls through your own
 * server, never ship keys in the app).
 *
 *   POST /halo/assist  JSON AssistRequest → AssistResult (Claude)
 *   POST /halo/stt     audio body → { text } (HALO_STT_URL, the Spark's Whisper,
 *                        for glasses audio; else OpenAI speech-to-text)
 *                      ?format=pcm16&rate=16000  raw little-endian PCM from the
 *                        glasses mic, wrapped into a WAV here
 *                      ?format=webm  the laptop mic stand-in (MediaRecorder)
 *
 * /halo/assist answers only the laptop itself (loopback): the dev server listens
 * on the LAN so the phone can load its page, and nobody else on the network
 * should be able to spend the key. /halo/stt has to take the phone's uploads,
 * so it is LAN-wide, like /notify: run the demo on a network you trust.
 *
 * Without ANTHROPIC_API_KEY (or OPENAI_API_KEY / HALO_STT_URL) an endpoint answers 503
 * { offline: true }, and the tracker falls back to the mock item's own
 * summary and drafts, so the demo still runs end to end. Keys are read from the
 * environment, or from a .env.local next to package.json (git-ignored via *.local).
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { fromLaptop } from './access.ts'
import Anthropic from '@anthropic-ai/sdk'
import type { AssistRequest, AssistResult } from '../src/shared/protocol.ts'

export type { AssistRequest, AssistResult }

export const ASSIST_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    say: { type: 'string' },
    drafts: { type: 'array', items: { type: 'string' } },
  },
  required: ['summary', 'say', 'drafts'],
  additionalProperties: false,
} as const

export const ASSIST_SYSTEM = `You help Jeff supervise several AI agents and chats from Even Realities G2 smart glasses. He sees a monochrome display of about 40 characters per line and acts with a tap, a swipe or a short spoken phrase.

For each request you get one item that needs him: which source it is from, what it says, and what he has said about it so far.

Return JSON with:
- summary: what this needs from him, at most 90 characters, plain words, no markdown.
- say: if he just said something, your answer to him in at most 90 characters; otherwise "".
- drafts: two or three replies he could send back to the source, best first, each at most 60 characters, written as Jeff in the first person. When he gave an instruction, the first draft carries it out faithfully.

When he asks for a draft to be rewritten (shorter, warmer, more formal), the first draft is that rewrite: same meaning and facts, only the tone or length changed as asked. The second draft is the original.

Never use emoji, dashes or quotation marks. Do not invent facts that are not in the item.`

export function assistPrompt(r: AssistRequest): string {
  const lines = [
    `Source: ${r.slot} (${r.role})`,
    `From: ${r.from}`,
    `Item: ${r.text}`,
  ]
  if (r.history.length) lines.push('So far:', ...r.history.map(h => `${h.who === 'you' ? 'Jeff' : 'You'}: ${h.text}`))
  const choices = Array.isArray(r.choices) ? r.choices.filter(c => typeof c === 'string').slice(0, 3) : []
  if (choices.length) lines.push(`The asker accepts these answers: ${choices.map(c => `"${c}"`).join(', ')}. If what Jeff says picks one of them, make your first draft exactly that answer; otherwise make it his instruction in his own words.`)
  if (r.kind === 'revise' && typeof r.draft === 'string') {
    lines.push(`Draft he picked: ${r.draft.slice(0, 200)}`, `Jeff wants it rewritten: ${r.utterance ?? ''}`)
  } else if (r.kind === 'talk' && r.utterance) lines.push(`Jeff just said: ${r.utterance}`)
  else lines.push('He just opened this item.')
  return lines.join('\n')
}

/** Clamp what the model returned to what the HUD can show. */
export function cleanResult(raw: unknown): AssistResult | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
  const drafts = Array.isArray(o.drafts) ? o.drafts.map(d => str(d, 80)).filter(Boolean).slice(0, 3) : []
  const summary = str(o.summary, 120)
  if (!summary && !drafts.length) return null
  return { summary, say: str(o.say, 120), drafts }
}

const MODEL = process.env.HALO_MODEL || 'claude-opus-5-5'

let client: Anthropic | null = null
const anthropic = () => (client ??= new Anthropic())

export async function assist(r: AssistRequest): Promise<AssistResult | { offline: true } | { error: string }> {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) return { offline: true }
  try {
    // Server-side fallbacks: on a policy refusal the API retries on a fallback
    // model inside the same call. Low effort, because this is a glance.
    const msg = await anthropic().beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: ASSIST_SCHEMA } },
      system: ASSIST_SYSTEM,
      messages: [{ role: 'user', content: assistPrompt(r) }],
    })
    if (msg.stop_reason === 'refusal') return { error: 'declined' }
    const text = msg.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join('')
    const out = cleanResult(JSON.parse(text))
    return out ?? { error: 'empty answer' }
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { error: 'bad Anthropic key' }
    if (e instanceof Anthropic.RateLimitError) return { error: 'rate limited' }
    if (e instanceof Anthropic.APIError) return { error: `Claude ${e.status ?? ''}`.trim() }
    if (e instanceof SyntaxError) return { error: 'bad JSON from Claude' }
    return { error: String(e).slice(0, 80) }
  }
}

// ── Speech to text ──────────────────────────────────────────────────────────

/** Wrap mono little-endian 16-bit PCM in a WAV header. */
export function pcm16ToWav(pcm: Uint8Array, rate: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + pcm.length)
  const v = new DataView(out.buffer)
  const ascii = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i) }
  ascii(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); ascii(8, 'WAVE')
  ascii(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  ascii(36, 'data'); v.setUint32(40, pcm.length, true)
  out.set(pcm, 44)
  return out
}

const STT_MODEL = process.env.HALO_STT_MODEL || 'whisper-1'

type SttResult = { text: string } | { offline: true } | { error: string }

/**
 * Resample mono s16le PCM to 16 kHz (linear), for the Spark service, which
 * reads every body as 16 kHz. Always a copy, so the result owns its buffer.
 */
export function pcm16To16k(pcm: Uint8Array, rate: number): Uint8Array<ArrayBuffer> {
  if (rate === 16000 || !(rate > 0)) return new Uint8Array(pcm)
  const src = new DataView(pcm.buffer, pcm.byteOffset, pcm.length & ~1)
  const inN = src.byteLength / 2
  const n = Math.floor(inN * 16000 / rate)
  const out = new Uint8Array(n * 2)
  const dst = new DataView(out.buffer)
  for (let i = 0; i < n; i++) {
    const t = i * rate / 16000, j = Math.floor(t), f = t - j
    const a = src.getInt16(j * 2, true)
    const b = j + 1 < inN ? src.getInt16((j + 1) * 2, true) : a
    dst.setInt16(i * 2, Math.round(a + (b - a) * f), true)
  }
  return out
}

/**
 * The faster-whisper service on the Spark (conferences repo, server/voice):
 * raw 16 kHz s16le mono in the body, `{ text }` back. HALO_STT_TOKEN, when set,
 * goes along as `Authorization: Bearer <token>` so the service can refuse
 * anyone else; without it nothing is added and the service decides.
 */
async function transcribeLocal(url: string, pcm: Uint8Array, rate: number): Promise<SttResult> {
  const token = process.env.HALO_STT_TOKEN?.trim()
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: pcm16To16k(pcm, rate),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) return { error: `local speech-to-text ${res.status}` }
  const j = (await res.json()) as { text?: string }
  return { text: (j.text ?? '').trim() }
}

/**
 * Glasses audio (pcm16) goes to HALO_STT_URL when it is set, and to OpenAI only
 * if that fails and OPENAI_API_KEY is there. The laptop mic's webm needs OpenAI.
 */
export async function transcribe(audio: Uint8Array, format: 'pcm16' | 'webm', rate = 16000): Promise<SttResult> {
  const local = format === 'pcm16' ? process.env.HALO_STT_URL : undefined
  const key = process.env.OPENAI_API_KEY
  if (!key && !local) return { offline: true }
  if (audio.length < 1000) return { error: 'too short' }
  if (local) {
    let out: SttResult
    try { out = await transcribeLocal(local, audio, rate) } catch (e) { out = { error: `local speech-to-text: ${String(e).slice(0, 60)}` } }
    if (!('error' in out) || !key) return out
    console.warn(`[halo] ${out.error}; trying OpenAI`)
  }
  if (!key) return { offline: true }
  const body = new FormData()
  const file = format === 'pcm16'
    ? new Blob([pcm16ToWav(audio, rate)], { type: 'audio/wav' })
    : new Blob([new Uint8Array(audio)], { type: 'audio/webm' })
  body.append('file', file, format === 'pcm16' ? 'speech.wav' : 'speech.webm')
  body.append('model', STT_MODEL)
  body.append('language', process.env.HALO_STT_LANG || 'en')
  try {
    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: `Bearer ${key}` }, body,
    })
    if (!res.ok) return { error: `speech-to-text ${res.status}` }
    const j = (await res.json()) as { text?: string }
    return { text: (j.text ?? '').trim() }
  } catch (e) {
    return { error: String(e).slice(0, 80) }
  }
}

// ── HTTP ────────────────────────────────────────────────────────────────────

const MAX_AUDIO = 4_000_000 // ~2 min of 16 kHz PCM

function readBody(req: IncomingMessage, max: number): Promise<Uint8Array | null> {
  return new Promise(resolve => {
    const chunks: Buffer[] = []
    let n = 0
    req.on('data', (c: Buffer) => { n += c.length; if (n <= max) chunks.push(c) })
    req.on('end', () => resolve(n > max ? null : new Uint8Array(Buffer.concat(chunks))))
    req.on('error', () => resolve(null))
  })
}

function reply(res: ServerResponse, code: number, body: unknown) {
  res.statusCode = code
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

const status = (r: object) => ('offline' in r ? 503 : 'error' in r ? 502 : 200)

/** The tracker runs on the laptop itself, so only it may spend the Claude key. */
export const isLoopback = (ip: string | undefined) =>
  !!ip && (ip === '::1' || ip.startsWith('127.') || ip.startsWith('::ffff:127.'))

export function assistHandler(run: typeof assist = assist) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') return reply(res, 405, { error: 'POST' })
    if (!fromLaptop(req)) return reply(res, 403, { error: 'laptop only' })
    const body = await readBody(req, 50_000)
    let r: AssistRequest
    try {
      r = JSON.parse(new TextDecoder().decode(body ?? new Uint8Array()))
    } catch {
      return reply(res, 400, { error: 'bad JSON' })
    }
    if (!r || (r.kind !== 'brief' && r.kind !== 'talk' && r.kind !== 'revise') || typeof r.text !== 'string') return reply(res, 400, { error: 'kind and text are required' })
    r.history = Array.isArray(r.history) ? r.history.slice(-8) : []
    const out = await run(r)
    reply(res, status(out), out)
  }
}

/**
 * The packaged glasses app (.ehpk) is not served by the laptop, so its upload
 * is cross-origin. Let it read the answer when its origin is not an ordinary
 * web site (a file:// or app scheme sends "null" or a custom scheme); a web
 * page from elsewhere still can't read transcripts.
 */
function appCors(req: IncomingMessage, res: ServerResponse) {
  const o = req.headers.origin
  if (o && (o === 'null' || !/^https?:\/\//.test(o))) res.setHeader('Access-Control-Allow-Origin', o)
}

/**
 * Which audio formats have a speech service right now: glasses audio (pcm16)
 * needs HALO_STT_URL or OPENAI_API_KEY, the laptop mic (webm) needs OpenAI.
 * Read on every call, so a key added to .env.local counts after Vite restarts.
 */
export function voiceAvailable(): { pcm16: boolean; webm: boolean } {
  const key = !!process.env.OPENAI_API_KEY?.trim()
  return { pcm16: key || !!process.env.HALO_STT_URL?.trim(), webm: key }
}

export function sttHandler(run: typeof transcribe = transcribe, voice: typeof voiceAvailable = voiceAvailable) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    appCors(req, res)
    // GET: which mics can be transcribed, so a hold can say "voice off" up front.
    if (req.method === 'GET') return reply(res, 200, voice())
    if (req.method !== 'POST') return reply(res, 405, { error: 'POST' })
    const url = new URL(req.url ?? '/', 'http://halo')
    const format = url.searchParams.get('format') === 'webm' ? 'webm' : 'pcm16'
    const rate = Number(url.searchParams.get('rate')) || 16000
    const audio = await readBody(req, MAX_AUDIO)
    if (!audio) return reply(res, 413, { error: 'too long' })
    const out = await run(audio, format, rate)
    reply(res, status(out), out)
  }
}
