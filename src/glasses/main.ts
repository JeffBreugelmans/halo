/**
 * GLASSES — the thin client. Runs in the Even App WebView on the phone, loaded
 * from the laptop's dev server via the EvenHub QR (`npm run glasses`).
 *
 * It does these things and nothing else:
 *  1. pushes whatever frame text the tracker sends to the G2 (latest wins:
 *     a frame that arrives mid-push replaces any older pending one, so the
 *     glasses never work through a backlog of stale poses),
 *  2. reports each push back (seq, ok, push time, fps) for latency numbers,
 *  3. forwards touchpad input to the tracker,
 *  4. in halo mode, opens the glasses microphone while you hold the touchpad,
 *     uploads what it heard to the laptop's /halo/stt, and passes the
 *     transcript back (the tracker sends { t: 'mic', on }),
 *  5. streams the glasses' IMU to the tracker while it asks (halo without the
 *     webcam reads nod down / chin up from it; { t: 'imu', on }).
 *
 * As a packaged Even Hub app (`npm run ehpk`) the page is not served by the
 * laptop, so it asks for the laptop's address on the phone screen (default
 * baked in at build time from HALO_SERVER) and keeps it in localStorage.
 *
 * In a plain desktop browser, SDK 0.0.14 hands back a stub bridge whose calls
 * fail (create=1, every push fails) rather than hanging as the headgames notes
 * describe for older versions. The relay part still works, so a second
 * browser tab on glasses.html is a phone stand-in for testing the pipe.
 */
import { AudioInputSource, ImuReportPace, waitForEvenAppBridge, type EvenAppBridge } from '@evenrealities/even_hub_sdk'
import { Display } from '../g2/display'
import { inputSource, normalize } from '../g2/input'
import { RelayLink } from '../shared/link'
import { HALO_STT_PATH, type GlassesInput, type InputSource, type ToGlasses, type ToTracker } from '../shared/protocol'
import '../ui.css'

let bridge: EvenAppBridge | null = null
let display: Display | null = null

let pending: { seq: number; text: string } | null = null
let pumping = false
let lastText = ' '
let framesIn = 0
let lastPushMs = 0

// Microphone (halo hold-to-talk). The mic call goes through pump() so it never
// overlaps a push: one bridge call at a time (headgames rule).
let micWanted: boolean | null = null
let micOpen = false
let micChunks: Uint8Array[] = []
let micBytes = 0
let micSince = 0
/**
 * Sample rate the PCM is assumed to have. The SDK does not document it; 16 kHz
 * mono s16le is the usual voice format. The tracker shows bytes per second on
 * mic close: ~32000 B/s confirms it, ~16000 means 8 kHz.
 */
const MIC_RATE = 16000

// IMU stream (halo glasses-only gestures). Switched through pump() like the mic.
let imuWanted: { on: boolean; pace: number } | null = null
let imuOn = false
let imuLastSent = 0
let imuCount = 0
/** At most this often to the tracker; the detector needs ~50 Hz, not every sample. */
const IMU_MIN_GAP_MS = 15

const el = (id: string) => document.getElementById(id) as HTMLElement
const log: string[] = []
function note(msg: string) {
  log.unshift(`${new Date().toLocaleTimeString()}  ${msg}`)
  if (log.length > 30) log.pop()
  console.log('[glasses]', msg)
}

const PACKAGED = import.meta.env.MODE === 'ehpk'
const SERVER_KEY = 'spatialg2.server'
/** '' = the host that served this page (QR sideload); else http://laptop:4173. */
const server = pickServer()

function pickServer(): string {
  const q = new URLSearchParams(location.search).get('server')
  let saved = ''
  try { saved = localStorage.getItem(SERVER_KEY) ?? '' } catch { /* private mode */ }
  return cleanServer(q ?? '') || (PACKAGED ? cleanServer(saved) || cleanServer(import.meta.env.VITE_HALO_SERVER ?? '') : '')
}

/** "192.168.1.5:4173" / "http://laptop:4173/" → "http://…:4173", or '' if unusable. */
function cleanServer(s: string): string {
  const t = s.trim()
  if (!t) return ''
  try {
    const u = new URL(/^https?:\/\//.test(t) ? t : `http://${t}`)
    return `${u.protocol}//${u.host}`
  } catch { return '' }
}

function serverForm() {
  const box = document.getElementById('server-box')
  if (!box) return
  box.hidden = !PACKAGED && !server
  const input = el('server-input') as HTMLInputElement
  input.value = server
  el('server-save').onclick = () => {
    const v = cleanServer(input.value)
    if (!v) { note('laptop address? e.g. 192.168.1.20:4173'); return }
    try { localStorage.setItem(SERVER_KEY, v) } catch { /* ignore */ }
    location.reload()
  }
}

const link = new RelayLink<ToGlasses, ToTracker>('glasses', onMessage, state => {
  if (state === 'open') link.send({ t: 'status', bridge: bridge ? 'ready' : 'waiting' })
}, server)

function onMessage(m: ToGlasses) {
  switch (m.t) {
    case 'ping':
      link.send({ t: 'pong', id: m.id, sentAt: m.sentAt })
      break
    case 'frame':
      framesIn++
      lastText = m.text
      pending = { seq: m.seq, text: m.text }
      void pump()
      break
    case 'mic':
      micWanted = m.on
      void pump()
      break
    case 'imu':
      imuWanted = { on: m.on, pace: m.pace ?? 500 }
      void pump()
      break
  }
}

/** Single-flight, latest-wins push loop (display.ts rule 2). */
async function pump() {
  if (pumping || !display) return
  pumping = true
  try {
    while (pending || micWanted !== null || imuWanted !== null) {
      if (micWanted !== null) { const on = micWanted; micWanted = null; await setMic(on); continue }
      if (imuWanted !== null) { const w = imuWanted; imuWanted = null; await setImu(w.on, w.pace); continue }
      const f = pending!
      pending = null
      const t0 = performance.now()
      const r = await display.push(f.text)
      lastPushMs = performance.now() - t0
      if (r === 'ok' || r === 'fail') {
        link.send({ t: 'shown', seq: f.seq, ok: r === 'ok', pushMs: lastPushMs, fps: display.fps() })
      }
    }
  } finally {
    pumping = false
  }
}

async function setMic(on: boolean) {
  if (!bridge) return
  if (on === micOpen) {
    // A release that overtook its open: answer anyway, so the tracker stops waiting.
    if (!on) link.send({ t: 'speech', error: 'mic was not open' })
    return
  }
  if (on) {
    micChunks = []; micBytes = 0; micSince = performance.now()
    let ok = false
    try { ok = await bridge.audioControl(true, AudioInputSource.Glasses) } catch (e) { note(`mic open failed: ${e}`) }
    micOpen = ok
    note(`mic open=${ok}`)
    link.send({ t: 'mic', on: true, ok })
    return
  }
  try { await bridge.audioControl(false) } catch (e) { note(`mic close failed: ${e}`) }
  micOpen = false
  const secs = (performance.now() - micSince) / 1000
  link.send({ t: 'mic', on: false, ok: true, bytes: micBytes, bytesPerSec: secs > 0 ? micBytes / secs : 0 })
  note(`mic closed: ${micBytes} B in ${secs.toFixed(1)} s`)
  void uploadSpeech(concat(micChunks))
  micChunks = []
}

/** imuControl, one bridge call like any other. Its answer goes to the tracker, so a host without an IMU leaves halo on the ring. */
async function setImu(on: boolean, pace: number) {
  if (!bridge || on === imuOn) return
  const p = (Object.values(ImuReportPace) as number[]).includes(pace) ? (pace as ImuReportPace) : ImuReportPace.P500
  let ok = false, error = ''
  try { ok = await bridge.imuControl(on, p) } catch (e) { error = String(e).slice(0, 80) }
  imuOn = on && ok
  note(`imu ${on ? 'on' : 'off'} pace ${p}: ${ok}${error ? ` (${error})` : ''}`)
  link.send({ t: 'imuState', on, ok, ...(error ? { error } : {}) })
}

/** audioPcm may arrive as a Uint8Array, a number[] or a base64 string (SDK note). */
function pcmBytes(v: unknown): Uint8Array | null {
  if (v instanceof Uint8Array) return v
  if (Array.isArray(v)) return Uint8Array.from(v as number[])
  if (typeof v === 'string') {
    try { return Uint8Array.from(atob(v), c => c.charCodeAt(0)) } catch { return null }
  }
  return null
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

async function uploadSpeech(pcm: Uint8Array) {
  if (pcm.length < 1000) { link.send({ t: 'speech', error: 'no audio' }); return }
  try {
    const res = await fetch(`${server}${HALO_STT_PATH}?format=pcm16&rate=${MIC_RATE}`, { method: 'POST', body: pcm as BodyInit })
    const j = (await res.json()) as { text?: string; error?: string; offline?: boolean }
    link.send(j.text !== undefined ? { t: 'speech', text: j.text } : { t: 'speech', error: j.offline ? 'no HALO_STT_URL or OPENAI_API_KEY' : j.error ?? `stt ${res.status}` })
  } catch (e) {
    link.send({ t: 'speech', error: String(e).slice(0, 60) })
  }
}

function forward(kind: GlassesInput, source: InputSource = 'unknown') {
  link.send({ t: 'input', kind, source })
}

async function boot() {
  serverForm()
  if (server) note(`laptop: ${server}`)
  note('waiting for bridge…')
  bridge = await waitForEvenAppBridge()
  note('bridge ready')

  // Events first, so double-tap exits even before the page exists (headgames rule 7).
  bridge.onEvenHubEvent(raw => {
    // Mic audio first: it arrives many times a second and is not a touch.
    const audio = (raw as { audioEvent?: { audioPcm?: unknown } }).audioEvent
    if (audio) {
      const pcm = micOpen ? pcmBytes(audio.audioPcm) : null
      if (pcm) { micChunks.push(pcm); micBytes += pcm.length }
      return
    }
    const ev = normalize(raw)
    switch (ev.kind) {
      case 'imu': {
        if (!imuOn) return
        imuCount++
        const at = performance.now()
        if (at - imuLastSent < IMU_MIN_GAP_MS) return
        imuLastSent = at
        link.send({ t: 'imu', x: ev.x, y: ev.y, z: ev.z, at })
        return
      }
      case 'double':
        forward('double')
        void bridge!.shutDownPageContainer(1)
        return
      case 'click':
      case 'scrollUp':
      case 'scrollDown':
      case 'hold':
      case 'holdRelease':
        note(`input ${ev.kind} (${inputSource(raw)})`)
        forward(ev.kind, inputSource(raw))
        return
      case 'foregroundEnter':
        if (display) void display.push(lastText, true)
        return
    }
  })

  // Small seed, never a full frame (headgames rule 4). `display` is published
  // only once create() has resolved: pump(), foregroundEnter and the resync
  // timer all key off it, and create() is not covered by Display's busy flag.
  // A frame that arrives meanwhile (the tracker usually runs first) waits in
  // `pending` and goes out on the pump() below. One bridge call at a time.
  const d = new Display(bridge, { containerName: 'spatial' })
  const created = await d.create('spatialG2 - waiting for tracker')
  display = d
  note(`page create=${created}`)
  link.send({ t: 'status', bridge: 'ready', created })
  void pump()
}

setInterval(() => {
  if (display && display.failStreak >= 4) {
    note('push failures — resyncing container')
    void display.resync(lastText)
  }
}, 1000)

setInterval(() => {
  el('relay').textContent = `${link.state} · tracker ${link.peers.tracker ? 'connected' : 'missing'}`
  el('relay').style.color = link.state === 'open' && link.peers.tracker ? '#4ade80' : '#f87171'
  el('bridge').textContent = bridge ? `ready · create ${display?.createStatus ?? '-'}` : 'waiting'
  el('bridge').style.color = bridge ? '#4ade80' : '#fbbf24'
  el('frames').textContent = `${framesIn} in · ${display?.pushOk ?? 0} ok · ${display?.pushFail ?? 0} failed${imuOn ? ` · imu ${imuCount}` : ''}`
  el('fps').textContent = `${(display?.fps() ?? 0).toFixed(1)} fps · last push ${lastPushMs.toFixed(0)} ms`
  el('frame').textContent = lastText
  el('log').textContent = log.join('\n')
}, 150)

void boot()
