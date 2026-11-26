/**
 * POST /imu/recording: the IMU probe (imu.html, on the phone) saves its
 * labelled takes on the laptop, because a download from inside the Even App's
 * WebView may go nowhere. Writes recordings/imu-<time>.json and a .csv beside
 * it (recordings/ is git-ignored). Open to the LAN, since the phone posts it;
 * it only accepts the probe's shape and at most 8 MB.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { toCsv, type Take } from '../src/imu/analyze.ts'

const MAX = 8 * 1024 * 1024

/** The probe's body, checked field by field (it comes over the LAN). */
export function parseRecording(body: unknown): { takes: Take[]; note: string } | null {
  const b = body as { takes?: unknown; note?: unknown } | null
  if (!b || !Array.isArray(b.takes) || b.takes.length > 500) return null
  const takes: Take[] = []
  for (const t of b.takes as Record<string, unknown>[]) {
    if (typeof t?.label !== 'string' || !/^[a-z-]{1,30}$/.test(t.label) || !Array.isArray(t.samples)) return null
    const samples = (t.samples as unknown[]).filter((s): s is [number, number, number, number] =>
      Array.isArray(s) && s.length === 4 && s.every(v => typeof v === 'number' && Number.isFinite(v)))
    takes.push({ label: t.label, pace: Number(t.pace) || 0, at: typeof t.at === 'string' ? t.at.slice(0, 40) : '', samples })
  }
  return { takes, note: typeof b.note === 'string' ? b.note.slice(0, 500) : '' }
}

export function imuRecordingHandler(dir: string, log: (m: string) => void = () => {}) {
  return (req: IncomingMessage, res: ServerResponse) => {
    const reply = (code: number, body: unknown) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)) }
    if (req.method !== 'POST') return reply(405, { error: 'POST' })
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => { size += c.length; if (size <= MAX) chunks.push(c) })
    req.on('end', () => {
      if (size > MAX) return reply(413, { error: 'too big' })
      let parsed: ReturnType<typeof parseRecording> = null
      try { parsed = parseRecording(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { /* bad JSON */ }
      if (!parsed) return reply(400, { error: 'expected { takes: [{ label, pace, at, samples: [[t, x, y, z]] }] }' })
      mkdirSync(dir, { recursive: true })
      const base = join(dir, `imu-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`)
      writeFileSync(`${base}.json`, JSON.stringify(parsed, null, 1))
      writeFileSync(`${base}.csv`, toCsv(parsed.takes))
      log(`imu probe: saved ${parsed.takes.length} takes to ${base}.json and .csv`)
      reply(200, { saved: `${base}.json`, takes: parsed.takes.length })
    })
  }
}
