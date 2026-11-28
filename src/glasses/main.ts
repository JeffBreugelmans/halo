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
 *     webcam reads nod down / chin up from it; { t: 'imu', on }),
 *  6. shows Halo's main settings and actions on the phone screen (Desk / Roam,
 *     arrange, setup, focus, hand gestures...), so the laptop page can stay in
 *     the background. The tracker owns them (src/shared/controls.ts).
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
import { composeFrame, rowY, SCREEN_W } from '../shared/hud'
import { ICON_BOX, iconPng } from '../shared/icons'
import { RelayLink, sessionStore } from '../shared/link'
import { CONTROL_NUMS, stepControl, type ControlAction, type ControlBool, type ControlKey, type ControlNum, type HaloControls } from '../shared/controls'
import { HALO_STT_PATH, type FromPairing, type GlassesInput, type InputSource, type PairRequest, type ToGlasses, type ToTracker } from '../shared/protocol'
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

// Corner icon (halo: the open card's slot as pixel art, top right). Sent
// through pump() like the mic. undefined = nothing to do; iconShown undefined
// = not known (after a resync or coming back to the foreground).
let iconWanted: string | null | undefined
let iconShown: string | null | undefined = null
let iconFails = 0

/** A Halo card is open (the tracker's { t: 'card' }): a double-tap closes it instead of exiting, once. */
let cardOpen = false
/** After this many failures the image stays off until the page reloads. */
const ICON_MAX_FAILS = 2

/**
 * Our block in the glasses' context menu (tap, then hold; the OS adds Display
 * off, Brightness and Close around it). A pick goes to the tracker as the same
 * controlAction as the phone page's button, so there is one arrange mode.
 * While arranging the item reads "Save arrangement" (Jeff, Nov 28): the label
 * follows the tracker's `controls`, and changing it is one page rebuild,
 * queued in pump() like any other bridge call. Picking it again finishes, and
 * so does a tap.
 */
const menuFor = (arranging: boolean) => [{ id: 1, name: arranging ? 'Save arrangement' : 'Arrange icons', action: 'arrange' as ControlAction }]
let MENU = menuFor(false)
/** What the glasses' menu says: arranging or not. null = nothing to change. */
let menuArranging = false
let menuWanted: boolean | null = null

/**
 * The OS sends foregroundEnter as the context menu slides in, and Bluetooth
 * traffic then puts the slide-in out of step between the two eyes (conferences
 * app, on the device). So nothing goes to the glasses for QUIET_MS after one;
 * then the screen is pushed again.
 */
const QUIET_MS = 2000
let quietUntil = 0
let quietTimer: ReturnType<typeof setTimeout> | null = null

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

// ── Pairing ─────────────────────────────────────────────────────────────────
// On the laptop's own network the relay needs no code. Elsewhere (or with
// HALO_PAIRING=on) it gives these glasses a code; the HUD and the phone screen
// show it, the laptop page enters it, and the token that comes back is kept
// so the pair survives a reload.

// Where the Halo page lives (www.jeffxr.com/halo is a 404; Nov 27).
const PAIR_WHERE = 'jeffxr.pages.dev/halo'
const session = sessionStore(server)
let pairCode: string | null = null

/** What the HUD shows while unpaired. */
function pairFrame(code: string): string {
  const mid = SCREEN_W / 2
  return composeFrame([
    { x: mid, y: rowY(1), text: 'Halo' },
    { x: mid, y: rowY(3), text: 'Link your laptop' },
    { x: mid, y: rowY(5), text: `${code.slice(0, 3)}  ${code.slice(3)}` },
    { x: mid, y: rowY(7), text: `Enter this code at ${PAIR_WHERE}` },
  ])
}

function showPairing(code: string | null) {
  pairCode = code
  const box = document.getElementById('pair-box')
  if (box) box.hidden = !code
  if (code) {
    el('pair-code').textContent = `${code.slice(0, 3)} ${code.slice(3)}`
    el('pair-where').textContent = PAIR_WHERE
    lastText = pairFrame(code)
    pending = { seq: 0, text: lastText }
    void pump()
  }
}

function onPairing(m: FromPairing) {
  switch (m.t) {
    case 'pairCode':
      note(`pairing code ${m.code}`)
      showPairing(m.code)
      break
    case 'paired':
      note('paired with a laptop')
      session.set(m.token)
      showPairing(null)
      lastText = 'Halo - paired, waiting for the laptop page'
      pending = { seq: 0, text: lastText }
      void pump()
      link.reconnect()
      break
    case 'unpaired':
      note('unpaired')
      session.set(null)
      break
    case 'pairState':
      el('pair-state').textContent = m.state === 'home' ? 'this laptop (no code needed)' : m.state
      el('btn-unpair').hidden = m.state !== 'paired'
      if (m.state !== 'unpaired') showPairing(null)
      break
  }
}

const link = new RelayLink<ToGlasses | FromPairing, ToTracker | PairRequest>('glasses', onMessage, state => {
  if (state === 'open') link.send({ t: 'status', bridge: bridge ? 'ready' : 'waiting' })
}, server, session.get)

function onMessage(m: ToGlasses | FromPairing) {
  if (m.t === 'pairCode' || m.t === 'paired' || m.t === 'unpaired' || m.t === 'pairState' || m.t === 'pairError') { onPairing(m as FromPairing); return }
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
    case 'icon':
      iconWanted = m.slot
      void pump()
      break
    case 'card':
      cardOpen = m.open
      break
    case 'controls':
      controls = m.c
      if (m.c.arranging !== menuArranging) { menuWanted = m.c.arranging; void pump() }
      renderControls()
      break
  }
}

// ── Halo controls ──────────────────────────────────────────────────────────
// Halo's main settings on the phone (src/shared/controls.ts). The tracker
// owns them: it sends the values when they change, and a change here goes
// back as setControl / controlAction and comes round again in the next
// 'controls'. Until the first one arrives the section stays hidden.

let controls: HaloControls | null = null

const TOGGLES: [ControlBool, string, string][] = [
  ['haloFocus', 'Focus mode', "Hold what isn't urgent while I work"],
  ['haloHands', 'Thumbs-up', 'Yes at the webcam, hand at face height'],
  ['haloCornerIcon', 'Card icon', "The app's picture in a card's corner"],
  ['status', 'Stats row', 'fps and push time on the glasses'],
]
const STEPS: [ControlNum, string, string][] = [
  ['haloBoxDeg', 'Open a card within', 'Size of the box where you look'],
  ['haloHoldMs', 'Hold to open', 'How long an icon stays in the box'],
]

function setControl(key: ControlKey, value: boolean | number) {
  if (controls) (controls.values as Record<string, boolean | number>)[key] = value
  link.send({ t: 'setControl', key, value })
  renderControls()
}

const controlAction = (action: ControlAction) => link.send({ t: 'controlAction', action })

/** The rows, built once; renderControls() fills in the values. Text goes in with textContent. */
function buildControls() {
  const rows = el('halo-rows')
  const what = (row: HTMLElement, name: string, hint: string) => {
    const w = document.createElement('span'); w.className = 'what'
    const b = document.createElement('b'); b.textContent = name
    const h = document.createElement('span'); h.textContent = hint
    w.append(b, h); row.append(w)
  }
  for (const [key, name, hint] of TOGGLES) {
    const row = document.createElement('label'); row.className = 'halo-row'
    what(row, name, hint)
    const box = document.createElement('input'); box.type = 'checkbox'; box.id = `ctl-${key}`
    box.onchange = () => setControl(key, box.checked)
    row.append(box); rows.append(row)
  }
  for (const [key, name, hint] of STEPS) {
    const row = document.createElement('div'); row.className = 'halo-row'
    what(row, name, hint)
    const step = document.createElement('span'); step.className = 'halo-step'
    const less = document.createElement('button'); less.type = 'button'; less.textContent = '−'; less.ariaLabel = `less: ${name}`
    const more = document.createElement('button'); more.type = 'button'; more.textContent = '+'; more.ariaLabel = `more: ${name}`
    const out = document.createElement('output'); out.id = `ctl-${key}`
    less.onclick = () => { if (controls) setControl(key, stepControl(key, controls.values[key], -1)) }
    more.onclick = () => { if (controls) setControl(key, stepControl(key, controls.values[key], 1)) }
    step.append(less, out, more); row.append(step); rows.append(row)
  }
  el('view-desk').onclick = () => setControl('haloRingOnly', false)
  el('view-roam').onclick = () => setControl('haloRingOnly', true)
  el('act-arrange').onclick = () => controlAction('arrange')
  el('act-setup').onclick = () => controlAction('setup')
  el('act-reset').onclick = () => controlAction('resetIcons')
  el('act-halo').onclick = () => controlAction('halo')
}

function renderControls() {
  const c = controls
  el('halo-box').hidden = !c
  if (!c) return
  const v = c.values
  const inHalo = c.mode === 'halo'
  el('halo-status').textContent = !inHalo ? `The laptop is in ${c.mode} mode`
    : c.arranging ? 'Arranging: hold the touchpad or the ring to move the icon in the box, tap when done'
      : `${v.haloRingOnly ? 'Roam' : 'Desk'} · ${c.waiting ? `${c.waiting} waiting` : 'nothing waiting'}`
  el('act-halo').hidden = inHalo
  el('view-desk').setAttribute('aria-pressed', String(!v.haloRingOnly))
  el('view-roam').setAttribute('aria-pressed', String(v.haloRingOnly))
  el('act-arrange').textContent = c.arranging ? 'Done arranging' : 'Arrange icons'
  el('act-arrange').setAttribute('aria-pressed', String(c.arranging))
  for (const [key] of TOGGLES) (el(`ctl-${key}`) as HTMLInputElement).checked = v[key]
  for (const [key] of STEPS) el(`ctl-${key}`).textContent = `${v[key]}${CONTROL_NUMS[key].unit}`
}

/** Single-flight, latest-wins push loop (display.ts rule 2). */
async function pump() {
  if (pumping || !display || performance.now() < quietUntil) return
  pumping = true
  try {
    while (pending || micWanted !== null || imuWanted !== null || iconWanted !== undefined || menuWanted !== null) {
      if (micWanted !== null) { const on = micWanted; micWanted = null; await setMic(on); continue }
      if (menuWanted !== null) { const a = menuWanted; menuWanted = null; await setMenu(a); continue }
      if (imuWanted !== null) { const w = imuWanted; imuWanted = null; await setImu(w.on, w.pace); continue }
      if (iconWanted !== undefined) { const s = iconWanted; iconWanted = undefined; await setIcon(s); continue }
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

/** The menu item's label for arranging or not: one page rebuild, then the corner icon again. */
async function setMenu(arranging: boolean) {
  if (!display || arranging === menuArranging) return
  const items = menuFor(arranging)
  const r = await display.setMenu(items)
  if (r === 'busy') { menuWanted ??= arranging; await new Promise(res => setTimeout(res, 50)); return }
  if (r === 'ok') { menuArranging = arranging; MENU = items; iconAgain(); note(`menu: ${items[0].name}`); return }
  note('menu label change failed')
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

/** The corner icon: one image update (the first also adds the container). */
async function setIcon(slot: string | null) {
  if (!display || slot === iconShown || iconFails >= ICON_MAX_FAILS) return
  // Nothing to clear on a page that never had the image.
  if (slot === null && !display.hasImage) { iconShown = null; return }
  const r = await display.showImage(iconPng(slot), ICON_BOX)
  // Another call (a foreground re-push or a resync) holds the bridge: try again shortly.
  if (r === 'busy') { iconWanted ??= slot; await new Promise(res => setTimeout(res, 50)); return }
  if (r === 'ok') { iconShown = slot; link.send({ t: 'iconState', slot, ok: true }); return }
  iconFails++
  iconShown = undefined
  const off = iconFails >= ICON_MAX_FAILS
  note(`icon ${slot ?? 'clear'} failed: ${display.lastImageError}${off ? ' (icons off)' : ''}`)
  link.send({ t: 'iconState', slot, ok: false, error: display.lastImageError, off })
}

/** After a rebuild or a return to the foreground the image may be gone: send it again. */
function iconAgain() {
  if (iconShown === undefined || iconWanted !== undefined) return
  const s = iconShown
  iconShown = undefined
  iconWanted = s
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
  buildControls()
  el('btn-unpair').onclick = () => { link.send({ t: 'unpair' }); session.set(null) }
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
    // A pick in the context menu: our items only (the OS handles its own).
    const pick = (raw as { menuItemClickEvent?: { itemID?: unknown } }).menuItemClickEvent
    if (pick) {
      const item = MENU.find(m => m.id === Number(pick.itemID))
      note(`menu: ${item?.name ?? `item ${String(pick.itemID)}`}`)
      if (item) controlAction(item.action)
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
        // A Halo card is open: the tracker closes it, the app stays (Jeff,
        // Nov 27). Only while the laptop is there to do it, and only once: the
        // flag drops now, so the next double-tap always offers to exit.
        if (cardOpen && link.state === 'open' && link.peers.tracker > 0) {
          cardOpen = false
          note('double-tap: close the card')
          forward('double')
          return
        }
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
        // Also fires as the context menu opens: stay quiet while it slides in,
        // then push the screen again (it may have been away).
        quietUntil = performance.now() + QUIET_MS
        if (quietTimer) clearTimeout(quietTimer)
        quietTimer = setTimeout(() => {
          quietTimer = null
          quietUntil = 0
          if (display) void display.push(lastText, true).then(() => { iconAgain(); void pump() })
        }, QUIET_MS)
        return
    }
  })

  // Small seed, never a full frame (headgames rule 4). `display` is published
  // only once create() has resolved: pump(), foregroundEnter and the resync
  // timer all key off it, and create() is not covered by Display's busy flag.
  // A frame that arrives meanwhile (the tracker usually runs first) waits in
  // `pending` and goes out on the pump() below. One bridge call at a time.
  const d = new Display(bridge, { containerName: 'spatial', menu: MENU })
  const created = await d.create('spatialG2 - waiting for tracker')
  display = d
  note(`page create=${created}`)
  link.send({ t: 'status', bridge: 'ready', created })
  void pump()
}

setInterval(() => {
  if (display && display.failStreak >= 4) {
    note('push failures — resyncing container')
    void display.resync(lastText).then(() => { iconAgain(); void pump() })
  }
}, 1000)

setInterval(() => {
  const live = link.state === 'open' && link.peers.tracker > 0
  el('conn').textContent = pairCode ? 'link your laptop to start' : live ? 'connected to your laptop' : link.state === 'open' ? 'waiting for the laptop page' : 'connecting to your laptop...'
  el('halo-box').classList.toggle('offline', !live)
  el('relay').textContent = `${link.state} · ${pairCode ? 'waiting for the code' : `tracker ${link.peers.tracker ? 'connected' : 'missing'}`}`
  el('relay').style.color = link.state === 'open' && link.peers.tracker ? '#4ade80' : '#f87171'
  el('bridge').textContent = bridge ? `ready · create ${display?.createStatus ?? '-'}` : 'waiting'
  el('bridge').style.color = bridge ? '#4ade80' : '#fbbf24'
  el('frames').textContent = `${framesIn} in · ${display?.pushOk ?? 0} ok · ${display?.pushFail ?? 0} failed${imuOn ? ` · imu ${imuCount}` : ''}`
  el('fps').textContent = `${(display?.fps() ?? 0).toFixed(1)} fps · last push ${lastPushMs.toFixed(0)} ms`
  el('frame').textContent = lastText
  el('log').textContent = log.join('\n')
}, 150)

void boot()
