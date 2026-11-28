/**
 * CAPTURE — film what the G2 shows, laid over a camera feed.
 *
 * The glasses have no camera and Even's app has no public way to record the
 * lens, but the HUD here is just text frames on the relay. This page joins
 * the relay as a 'viewer', draws each frame the way the glasses lay it out,
 * adds it (additive blend, like the waveguide) over a camera, and records the
 * result with MediaRecorder. It sends nothing, so it can't disturb the demo.
 *
 * Where to open it (the camera needs a secure context):
 *  - laptop:  http://localhost:4173/capture.html, with any camera the laptop
 *             sees (the phone as a webcam works: Phone Link, Camo, DroidCam,
 *             Continuity Camera).
 *  - OBS:     a Browser Source on capture.html?bg=transparent&ui=0 over your
 *             own camera source. OBS composites, OBS records.
 *  - phone:   over https, e.g. `tailscale serve --bg 4173` and open
 *             https://<laptop>.<tailnet>.ts.net/capture.html.
 *
 * URL options: bg=camera|black|transparent, ui=0, sync=auto|sent|shown,
 * relay=<ws(s) url> (another dev server's relay), facing=user|environment.
 */
import { SCREEN_H, SCREEN_W } from '../shared/hud'
import { RELAY_PATH } from '../shared/protocol'
import {
  DEFAULT_PLACEMENT, DEFAULT_STYLE, FrameGate, clampPlacement, coverFit, drawHud, drawHudStill, fileName, hudRect, pickMime, stillName, wideCrop,
  type HudStyle, type Placement, type Sync,
} from './compose'

type Bg = 'camera' | 'black' | 'transparent'

interface Settings {
  bg: Bg
  facing: 'environment' | 'user'
  deviceId: string
  res: 720 | 1080
  sync: Sync
  mic: boolean
  touches: boolean
  mirror: boolean
  place: Placement
  style: HudStyle
}

const STORE_KEY = 'spatialg2.capture'
const q = new URLSearchParams(location.search)

function loadSettings(): Settings {
  const base: Settings = {
    bg: 'camera', facing: 'environment', deviceId: '', res: 1080, sync: 'auto', mic: true, touches: true, mirror: false,
    place: { ...DEFAULT_PLACEMENT }, style: { ...DEFAULT_STYLE },
  }
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Partial<Settings>
    Object.assign(base, s, { place: { ...base.place, ...s.place }, style: { ...base.style, ...s.style } })
  } catch { /* private window or bad JSON */ }
  const bg = q.get('bg'); if (bg === 'camera' || bg === 'black' || bg === 'transparent') base.bg = bg
  const sync = q.get('sync'); if (sync === 'auto' || sync === 'sent' || sync === 'shown') base.sync = sync
  const facing = q.get('facing'); if (facing === 'user' || facing === 'environment') base.facing = facing
  base.place = clampPlacement(base.place)
  return base
}
const settings = loadSettings()
const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(settings)) } catch { /* ignore */ } }

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = el<HTMLCanvasElement>('out')
const ctx = canvas.getContext('2d')!
const video = el<HTMLVideoElement>('cam')
const ui = el('ui')
if (q.get('ui') === '0') document.body.classList.add('bare')
if (settings.bg === 'transparent') document.body.classList.add('transparent')

// ── Relay ───────────────────────────────────────────────────────────────────

const gate = new FrameGate(settings.sync)
const stats = { frames: 0, shown: 0, tracker: 0, glasses: 0, link: 'connecting' }
let touch: { label: string; until: number } | null = null

function relayUrl() {
  const given = q.get('relay')
  if (given) {
    const u = new URL(given, location.href)
    if (!u.searchParams.has('role')) u.searchParams.set('role', 'viewer')
    return u.toString()
  }
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${RELAY_PATH}?role=viewer`
}

/** Halo's corner icon (the open card's slot), drawn where the glasses' image container is. */
let hudIcon: string | null = null

function connect() {
  const ws = new WebSocket(relayUrl())
  stats.link = 'connecting'
  ws.onopen = () => { stats.link = 'open' }
  ws.onclose = () => { stats.link = 'closed'; setTimeout(connect, 1000) }
  ws.onmessage = ev => {
    let m: { t?: string; seq?: number; text?: string; ok?: boolean; kind?: string; source?: string; tracker?: number; glasses?: number; slot?: string | null }
    try { m = JSON.parse(String(ev.data)) } catch { return }
    const now = performance.now()
    switch (m.t) {
      case 'frame':
        stats.frames++
        gate.onFrame(Number(m.seq) || 0, String(m.text ?? ''), now)
        break
      case 'icon':
        hudIcon = typeof m.slot === 'string' ? m.slot : null
        break
      case 'shown':
        if (m.ok) stats.shown++
        gate.onShown(Number(m.seq) || 0, !!m.ok, now)
        break
      case 'peers':
        stats.tracker = m.tracker ?? 0
        stats.glasses = m.glasses ?? 0
        gate.glasses = stats.glasses
        break
      case 'input':
        if (settings.touches) touch = { label: touchLabel(m.kind, m.source), until: now + 700 }
        break
    }
  }
}
connect()

function touchLabel(kind?: string, source?: string) {
  const what: Record<string, string> = { click: 'tap', double: 'double tap', scrollUp: 'swipe up', scrollDown: 'swipe down', hold: 'hold', holdRelease: 'release' }
  const where = source === 'ring' ? 'ring' : source === 'left' || source === 'right' ? `${source} touchpad` : ''
  return [what[kind ?? ''] ?? kind ?? '', where].filter(Boolean).join(' · ')
}

// ── Camera ──────────────────────────────────────────────────────────────────

let stream: MediaStream | null = null
let camError = ''

async function startCamera() {
  stopStream()
  camError = ''
  // Transparent is for OBS, which records its own audio (and can't answer a mic prompt).
  const audio = settings.mic && settings.bg !== 'transparent'
  if (settings.bg !== 'camera' && !audio) return
  if (!navigator.mediaDevices?.getUserMedia) {
    camError = window.isSecureContext ? 'this browser has no camera API' : 'camera needs https or localhost (see the notes)'
    return
  }
  const h = settings.res
  const videoC: MediaTrackConstraints | false = settings.bg === 'camera'
    ? (settings.deviceId
        ? { deviceId: { exact: settings.deviceId }, height: { ideal: h }, width: { ideal: (h * 16) / 9 }, frameRate: { ideal: 30 } }
        : { facingMode: settings.facing, height: { ideal: h }, width: { ideal: (h * 16) / 9 }, frameRate: { ideal: 30 } })
    : false
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: videoC, audio })
  } catch (e) {
    // A remembered camera may be gone (unplugged phone webcam): fall back once.
    if (settings.deviceId) {
      settings.deviceId = ''
      save()
      return startCamera()
    }
    camError = `camera: ${(e as Error).message || e}`
    return
  }
  video.srcObject = stream
  await video.play().catch(() => {})
  void listCameras()
}

function stopStream() {
  stream?.getTracks().forEach(t => t.stop())
  stream = null
  video.srcObject = null
}

async function listCameras() {
  const sel = el<HTMLSelectElement>('device')
  const devices = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(d => d.kind === 'videoinput')
  const current = stream?.getVideoTracks()[0]?.getSettings().deviceId ?? settings.deviceId
  sel.innerHTML = ''
  const auto = new Option(settings.facing === 'user' ? 'front camera' : 'back camera', '')
  sel.add(auto)
  devices.forEach((d, i) => sel.add(new Option(d.label || `camera ${i + 1}`, d.deviceId)))
  sel.value = settings.deviceId && devices.some(d => d.deviceId === current) ? current : ''
}

// ── Drawing ─────────────────────────────────────────────────────────────────

let recSize: { w: number; h: number } | null = null

function outputSize() {
  if (recSize) return recSize
  if (settings.bg === 'camera' && video.videoWidth) return { w: video.videoWidth, h: video.videoHeight }
  // No camera: 16:9 at the chosen height, or 9:16 on a portrait phone.
  const portrait = innerHeight > innerWidth
  const h = settings.res, w = Math.round((h * 16) / 9)
  return portrait ? { w: h, h: w } : { w, h }
}

function draw() {
  const { w, h } = outputSize()
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = 1
  if (settings.bg === 'transparent') ctx.clearRect(0, 0, w, h)
  else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h) }
  if (settings.bg === 'camera' && video.readyState >= 2) {
    const f = coverFit(video.videoWidth, video.videoHeight, w, h)
    ctx.save()
    if (settings.mirror) { ctx.translate(w, 0); ctx.scale(-1, 1) }
    ctx.drawImage(video, f.x, f.y, f.w, f.h)
    ctx.restore()
  }
  drawHud(ctx, gate.text, hudRect(w, h, settings.place), settings.style, hudIcon)

  const now = performance.now()
  if (touch && now < touch.until) {
    const s = Math.max(1, h / 720)
    ctx.save()
    ctx.globalAlpha = Math.min(1, (touch.until - now) / 250)
    ctx.font = `600 ${Math.round(22 * s)}px system-ui, -apple-system, sans-serif`
    ctx.textBaseline = 'bottom'
    const pad = 12 * s, tw = ctx.measureText(touch.label).width
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.fillRect(24 * s, h - 24 * s - 30 * s - pad, tw + pad * 2, 30 * s + pad)
    ctx.fillStyle = '#fff'
    ctx.fillText(touch.label, 24 * s + pad, h - 24 * s - pad / 2)
    ctx.restore()
  }
  updateStatus()
  requestAnimationFrame(draw)
}

let lastStatus = 0
function updateStatus() {
  const now = performance.now()
  if (now - lastStatus < 250) return
  lastStatus = now
  const sync = gate.sync === 'auto' ? (stats.glasses ? 'as shown' : 'as sent') : gate.sync === 'shown' ? 'as shown' : 'as sent'
  const parts = [
    `relay ${stats.link}`,
    `${stats.tracker} tracker · ${stats.glasses} glasses`,
    `${stats.frames} frames (${sync})`,
  ]
  if (camError) parts.push(camError)
  if (recorder) parts.push(`● rec ${fmtTime((now - recStart) / 1000)}`)
  el('status').textContent = parts.join('  ·  ')
  el('status').classList.toggle('bad', !!camError || stats.link !== 'open')
}
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

// ── Moving and sizing the HUD ───────────────────────────────────────────────

// Positions on the canvas element map to output fractions through its
// displayed box (object-fit: contain leaves bars, so use the content box).
function toOutput(clientX: number, clientY: number) {
  const r = canvas.getBoundingClientRect()
  const s = Math.min(r.width / canvas.width, r.height / canvas.height)
  const cw = canvas.width * s, ch = canvas.height * s
  const ox = r.left + (r.width - cw) / 2, oy = r.top + (r.height - ch) / 2
  return { fx: (clientX - ox) / cw, fy: (clientY - oy) / ch }
}

const pointers = new Map<number, { x: number; y: number }>()
let pinch: { d: number; width: number } | null = null

canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()]
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), width: settings.place.width }
  }
})
canvas.addEventListener('pointermove', e => {
  const prev = pointers.get(e.pointerId)
  if (!prev) return
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pointers.size === 2 && pinch) {
    const [a, b] = [...pointers.values()]
    setPlace({ width: pinch.width * (Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.d)) })
  } else if (pointers.size === 1) {
    const p0 = toOutput(prev.x, prev.y), p1 = toOutput(e.clientX, e.clientY)
    setPlace({ cx: settings.place.cx + (p1.fx - p0.fx), cy: settings.place.cy + (p1.fy - p0.fy) })
  }
})
const lift = (e: PointerEvent) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; if (!pointers.size) save() }
canvas.addEventListener('pointerup', lift)
canvas.addEventListener('pointercancel', lift)
canvas.addEventListener('wheel', e => {
  e.preventDefault()
  setPlace({ width: settings.place.width * Math.exp(-e.deltaY * 0.001) })
  save()
}, { passive: false })

function setPlace(p: Partial<Placement>) {
  settings.place = clampPlacement({ ...settings.place, ...p })
  el<HTMLInputElement>('size').value = String(Math.round(settings.place.width * 100))
}

// ── Recording ───────────────────────────────────────────────────────────────

let recorder: MediaRecorder | null = null
let recStart = 0
let lastClip: { blob: Blob; name: string; url: string } | null = null

function startRecording() {
  if (recorder) return
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
    camError = 'this browser cannot record a canvas'
    return
  }
  const mime = pickMime(t => MediaRecorder.isTypeSupported(t))
  recSize = { w: canvas.width, h: canvas.height }
  const out = canvas.captureStream(30)
  stream?.getAudioTracks().forEach(t => out.addTrack(t))
  const chunks: Blob[] = []
  const rec = new MediaRecorder(out, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: recSize.h >= 1080 ? 12_000_000 : 6_000_000 })
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
  rec.onstop = () => {
    out.getVideoTracks().forEach(t => t.stop())
    const type = rec.mimeType || mime || 'video/webm'
    const blob = new Blob(chunks, { type })
    if (lastClip) URL.revokeObjectURL(lastClip.url)
    lastClip = { blob, name: fileName(new Date(), type), url: URL.createObjectURL(blob) }
    showClip()
  }
  rec.start(1000)
  recorder = rec
  recStart = performance.now()
  document.body.classList.add('recording')
  el('rec').textContent = 'stop'
}

function stopRecording() {
  if (!recorder) return
  recorder.stop()
  recorder = null
  recSize = null
  document.body.classList.remove('recording')
  el('rec').textContent = 'record'
}

function showClip() {
  if (!lastClip) return
  const a = el<HTMLAnchorElement>('save')
  a.href = lastClip.url
  a.download = lastClip.name
  el('clipinfo').textContent = `${lastClip.name} · ${(lastClip.blob.size / 1e6).toFixed(1)} MB`
  const file = new File([lastClip.blob], lastClip.name, { type: lastClip.blob.type })
  el('share').hidden = !(navigator.canShare?.({ files: [file] }))
  el('clip').hidden = false
}

el('share').addEventListener('click', () => {
  if (!lastClip) return
  const file = new File([lastClip.blob], lastClip.name, { type: lastClip.blob.type })
  navigator.share?.({ files: [file] }).catch(() => {})
})
el('clipclose').addEventListener('click', () => { el('clip').hidden = true })

// ── Stills (Even Hub listing screenshots, slides) ───────────────────────────

function download(c: HTMLCanvasElement, name: string) {
  c.toBlob(b => {
    if (!b) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(b)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  }, 'image/png')
}

/**
 * Three PNGs of this moment: the HUD alone at 576x288 (what the glasses
 * render, the shape Even Hub's simulator exports), the scene cropped to the
 * same 2:1 shape around the HUD, and the full frame.
 */
function saveStills() {
  const d = new Date()
  const hud = document.createElement('canvas')
  hud.width = SCREEN_W; hud.height = SCREEN_H
  drawHudStill(hud.getContext('2d')!, gate.text, false, hudIcon)
  download(hud, stillName(d, 'hud'))
  const r = wideCrop(canvas.width, canvas.height, hudRect(canvas.width, canvas.height, settings.place))
  const wide = document.createElement('canvas')
  wide.width = r.w; wide.height = r.h
  wide.getContext('2d')!.drawImage(canvas, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h)
  download(wide, stillName(d, 'scene-2x1'))
  download(canvas, stillName(d, 'scene'))
  const b = el('still')
  b.textContent = 'saved'
  setTimeout(() => { b.textContent = 'still' }, 1000)
}

// ── Controls ────────────────────────────────────────────────────────────────

const toggleRec = () => (recorder ? stopRecording() : startRecording())
el('rec').addEventListener('click', toggleRec)
el('still').addEventListener('click', saveStills)
el('hide').addEventListener('click', () => document.body.classList.toggle('bare'))
el('gear').addEventListener('click', () => ui.classList.toggle('open'))

function bindSelect(id: string, get: () => string, set: (v: string) => void, after?: () => void) {
  const s = el<HTMLSelectElement>(id)
  s.value = get()
  s.addEventListener('change', () => { set(s.value); save(); after?.() })
}
function bindCheck(id: string, get: () => boolean, set: (v: boolean) => void, after?: () => void) {
  const c = el<HTMLInputElement>(id)
  c.checked = get()
  c.addEventListener('change', () => { set(c.checked); save(); after?.() })
}
function bindRange(id: string, get: () => number, set: (v: number) => void) {
  const r = el<HTMLInputElement>(id)
  r.value = String(get())
  r.addEventListener('input', () => { set(Number(r.value)); save() })
}

bindSelect('bg', () => settings.bg, v => { settings.bg = v as Bg }, () => {
  document.body.classList.toggle('transparent', settings.bg === 'transparent')
  void startCamera()
})
bindSelect('facing', () => settings.facing, v => { settings.facing = v as Settings['facing']; settings.deviceId = '' }, () => void startCamera())
bindSelect('device', () => settings.deviceId, v => { settings.deviceId = v }, () => void startCamera())
bindSelect('res', () => String(settings.res), v => { settings.res = Number(v) === 720 ? 720 : 1080 }, () => void startCamera())
bindSelect('sync', () => settings.sync, v => { settings.sync = v as Sync; gate.sync = settings.sync })
bindCheck('mic', () => settings.mic, v => { settings.mic = v }, () => void startCamera())
bindCheck('touches', () => settings.touches, v => { settings.touches = v })
bindCheck('mirror', () => settings.mirror, v => { settings.mirror = v })
bindCheck('outline', () => settings.style.outline, v => { settings.style.outline = v })
bindRange('size', () => Math.round(settings.place.width * 100), v => setPlace({ width: v / 100 }))
bindRange('opacity', () => Math.round(settings.style.opacity * 100), v => { settings.style.opacity = v / 100 })
bindRange('glow', () => settings.style.glow, v => { settings.style.glow = v })
const color = el<HTMLInputElement>('color')
color.value = settings.style.color
color.addEventListener('input', () => { settings.style.color = color.value; save() })
el('reset').addEventListener('click', () => {
  settings.place = { ...DEFAULT_PLACEMENT }
  settings.style = { ...DEFAULT_STYLE }
  setPlace({})
  el<HTMLInputElement>('opacity').value = String(Math.round(settings.style.opacity * 100))
  el<HTMLInputElement>('glow').value = String(settings.style.glow)
  el<HTMLInputElement>('outline').checked = settings.style.outline
  color.value = settings.style.color
  save()
})

addEventListener('keydown', e => {
  if ((e.target as HTMLElement).closest('input, select')) return
  const nudge = e.shiftKey ? 0.02 : 0.005
  switch (e.key) {
    case 'r': case 'R': toggleRec(); break
    case 's': case 'S': saveStills(); break
    case 'h': case 'H': document.body.classList.toggle('bare'); break
    case 'ArrowLeft': setPlace({ cx: settings.place.cx - nudge }); break
    case 'ArrowRight': setPlace({ cx: settings.place.cx + nudge }); break
    case 'ArrowUp': setPlace({ cy: settings.place.cy - nudge }); break
    case 'ArrowDown': setPlace({ cy: settings.place.cy + nudge }); break
    case '+': case '=': setPlace({ width: settings.place.width * 1.03 }); break
    case '-': setPlace({ width: settings.place.width / 1.03 }); break
    default: return
  }
  e.preventDefault()
  save()
})

void startCamera()
requestAnimationFrame(draw)
