import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { assistHandler, assistPrompt, cleanResult, isLoopback, pcm16To16k, pcm16ToWav, sttHandler, transcribe, voiceAvailable } from './halo'

let http: Server | null = null
afterEach(() => new Promise<void>(r => (http ? http.close(() => r()) : r())))

async function serve(handler: (req: never, res: never) => unknown): Promise<string> {
  http = createServer(handler as never)
  await new Promise<void>(r => http!.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(http.address() as AddressInfo).port}`
}

const brief = { kind: 'brief', slot: 'repo', role: 'a coding agent', from: 'agent', text: 'Open a PR?', history: [] }

describe('halo server', () => {
  it('wraps PCM in a valid mono 16-bit WAV header', () => {
    const wav = pcm16ToWav(new Uint8Array(3200), 16000)
    const v = new DataView(wav.buffer)
    const ascii = (o: number) => String.fromCharCode(...wav.slice(o, o + 4))
    expect(ascii(0)).toBe('RIFF')
    expect(ascii(8)).toBe('WAVE')
    expect(v.getUint32(4, true)).toBe(36 + 3200)
    expect(v.getUint16(22, true)).toBe(1)
    expect(v.getUint32(24, true)).toBe(16000)
    expect(v.getUint32(28, true)).toBe(32000)
    expect(v.getUint32(40, true)).toBe(3200)
    expect(wav.length).toBe(44 + 3200)
  })

  it('clamps what Claude returns to what the HUD can show', () => {
    const r = cleanResult({ summary: 'a\n b'.repeat(80), say: 7, drafts: ['one', '', 'two', 'three', 'four'] })!
    expect(r.summary.length).toBeLessThanOrEqual(120)
    expect(r.summary).not.toContain('\n')
    expect(r.say).toBe('')
    expect(r.drafts).toEqual(['one', 'two', 'three'])
    expect(cleanResult({ summary: '', drafts: [] })).toBeNull()
    expect(cleanResult('nope')).toBeNull()
  })

  it('tells Claude what Jeff just said, with the history', () => {
    const p = assistPrompt({ ...brief, kind: 'talk', history: [{ who: 'you', text: 'wait' }], utterance: 'open it' } as never)
    expect(p).toContain('Item: Open a PR?')
    expect(p).toContain('Jeff: wait')
    expect(p).toContain('Jeff just said: open it')
  })

  it('asks Claude to rewrite the picked draft', () => {
    const p = assistPrompt({ ...brief, kind: 'revise', history: [], utterance: 'shorter', draft: 'Yes, 3 pm works for me' } as never)
    expect(p).toContain('Draft he picked: Yes, 3 pm works for me')
    expect(p).toContain('Jeff wants it rewritten: shorter')
    expect(p).not.toContain('He just opened')
  })

  it('assist: 503 offline without a key, 400 on bad input, answers on success', async () => {
    let mode: 'offline' | 'ok' = 'offline'
    const url = await serve(assistHandler(async () => (mode === 'offline' ? { offline: true } : { summary: 's', say: '', drafts: ['d'] })) as never)
    const post = (body: string) => fetch(`${url}/halo/assist`, { method: 'POST', body })
    let res = await post(JSON.stringify(brief))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ offline: true })
    expect((await post('{')).status).toBe(400)
    expect((await post(JSON.stringify({ kind: 'other', text: 'x' }))).status).toBe(400)
    mode = 'ok'
    res = await post(JSON.stringify(brief))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ summary: 's', say: '', drafts: ['d'] })
    expect((await fetch(`${url}/halo/assist`)).status).toBe(405)
  })

  it('assist answers the laptop only', () => {
    expect(isLoopback('127.0.0.1')).toBe(true)
    expect(isLoopback('::1')).toBe(true)
    expect(isLoopback('::ffff:127.0.0.1')).toBe(true)
    expect(isLoopback('192.168.68.83')).toBe(false)
    expect(isLoopback(undefined)).toBe(false)
  })

  it('stt: passes format and rate through, and reports offline', async () => {
    const seen: unknown[] = []
    const url = await serve(sttHandler(async (audio, format, rate) => {
      seen.push({ n: audio.length, format, rate })
      return format === 'webm' ? { offline: true } : { text: 'hello' }
    }) as never)
    let res = await fetch(`${url}/halo/stt?format=pcm16&rate=8000`, { method: 'POST', body: new Uint8Array(2000) })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ text: 'hello' })
    res = await fetch(`${url}/halo/stt?format=webm`, { method: 'POST', body: new Uint8Array(10) })
    expect(res.status).toBe(503)
    expect(seen).toEqual([{ n: 2000, format: 'pcm16', rate: 8000 }, { n: 10, format: 'webm', rate: 16000 }])
  })

  it('stt GET says which mics have a speech service', async () => {
    const url = await serve(sttHandler(undefined, () => ({ pcm16: true, webm: false })) as never)
    const res = await fetch(`${url}/halo/stt`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ pcm16: true, webm: false })
    const saved = { url: process.env.HALO_STT_URL, key: process.env.OPENAI_API_KEY }
    try {
      delete process.env.HALO_STT_URL; delete process.env.OPENAI_API_KEY
      expect(voiceAvailable()).toEqual({ pcm16: false, webm: false })
      process.env.HALO_STT_URL = 'http://spark/voice'
      expect(voiceAvailable()).toEqual({ pcm16: true, webm: false })
      process.env.OPENAI_API_KEY = 'sk-test'
      expect(voiceAvailable()).toEqual({ pcm16: true, webm: true })
    } finally {
      for (const [k, v] of [['HALO_STT_URL', saved.url], ['OPENAI_API_KEY', saved.key]] as const) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v
      }
    }
  })

  it('resamples 8 kHz PCM to 16 kHz, linearly', () => {
    const src = new Uint8Array(6)
    const v = new DataView(src.buffer)
    v.setInt16(0, 0, true); v.setInt16(2, 1000, true); v.setInt16(4, -1000, true)
    const out = pcm16To16k(src, 8000)
    const o = new DataView(out.buffer)
    expect(out.length).toBe(12)
    expect([0, 1, 2, 3, 4, 5].map(i => o.getInt16(i * 2, true))).toEqual([0, 500, 1000, 0, -1000, -1000])
    expect(pcm16To16k(src, 16000)).toEqual(src)
  })

  describe('stt via HALO_STT_URL (the Spark)', () => {
    const saved = { url: process.env.HALO_STT_URL, key: process.env.OPENAI_API_KEY, token: process.env.HALO_STT_TOKEN }
    afterEach(() => {
      for (const [k, v] of [['HALO_STT_URL', saved.url], ['OPENAI_API_KEY', saved.key], ['HALO_STT_TOKEN', saved.token]] as const) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v
      }
    })

    it('posts raw 16 kHz PCM and returns its text; webm still needs OpenAI', async () => {
      const got: { n: number; type?: string; auth?: string }[] = []
      const url = await serve(((req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => {
        let n = 0
        req.on('data', (c: Buffer) => (n += c.length))
        req.on('end', () => {
          got.push({ n, type: req.headers['content-type'], ...(req.headers.authorization ? { auth: req.headers.authorization } : {}) })
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ text: ' send it ', match: null, intent: null }))
        })
      }) as never)
      process.env.HALO_STT_URL = `${url}/voice/transcribe`
      delete process.env.OPENAI_API_KEY
      delete process.env.HALO_STT_TOKEN
      expect(await transcribe(new Uint8Array(4000), 'pcm16', 8000)).toEqual({ text: 'send it' })
      expect(got).toEqual([{ n: 8000, type: 'application/octet-stream' }])
      expect(await transcribe(new Uint8Array(4000), 'webm')).toEqual({ offline: true })
      // With HALO_STT_TOKEN the service gets it as a bearer header.
      process.env.HALO_STT_TOKEN = ' test-token '
      expect(await transcribe(new Uint8Array(4000), 'pcm16')).toEqual({ text: 'send it' })
      expect(got[1]).toEqual({ n: 4000, type: 'application/octet-stream', auth: 'Bearer test-token' })
    })

    it('reports a failing service when there is no OpenAI key to fall back on', async () => {
      const url = await serve(((_req: unknown, res: import('node:http').ServerResponse) => {
        res.statusCode = 503; res.end('{"detail":"model still loading"}')
      }) as never)
      process.env.HALO_STT_URL = `${url}/voice/transcribe`
      delete process.env.OPENAI_API_KEY
      expect(await transcribe(new Uint8Array(4000), 'pcm16')).toEqual({ error: 'local speech-to-text 503' })
    })
  })
})
