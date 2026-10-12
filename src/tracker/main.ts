/**
 * TRACKER — runs in a laptop browser tab (http://localhost:4173/tracker.html).
 *
 * webcam → MediaPipe face transform → head pose in the screen frame →
 * filtered → HUD frame for the current mode → relay → phone → glasses.
 *
 * Also draws, on the laptop itself: a head cursor (where the display's centre
 * ray hits the screen), the aim target, and a preview of the exact frame the
 * glasses were sent. Run it fullscreen (F) so screen pixels = page pixels.
 */
import { FaceTracker } from './face'
import { OneEuro, OneEuroBank } from './filter'
import {
  eulerFromRotation, poseFromMediaPipe, rotationFromEuler, type Pose,
} from '../shared/math'
import { LINE_H, ROWS, SCREEN_H, SCREEN_W, byteLength, composeFrame, layoutFrame } from '../shared/hud'
import { RelayLink } from '../shared/link'
import type { ToGlasses, ToTracker } from '../shared/protocol'
import {
  aimAt, displayForward, eyePosition, hitScreenPlane, screenPixel, screenPoint,
  type HudModel, type ScreenSetup,
} from './geometry'
import { MODES, frameItems, type Mode } from './frames'
import './tracker.css'

// ── Settings (persisted per browser; all of it is re-enterable) ──────────────

interface Settings {
  widthCm: number
  cameraAboveTopCm: number
  depthScale: number
  hfovDeg: number
  outsetCm: number
  outline: boolean
  status: boolean
  smooth: boolean
  mode: Mode
  aim: { yaw: number; pitch: number }
}

const DEFAULTS: Settings = {
  widthCm: 30,
  cameraAboveTopCm: 1,
  depthScale: 1,
  // A guess, not a measured G2 number. Phase 4 calibration replaces it.
  hfovDeg: 25,
  outsetCm: 1.5,
  outline: false,
  status: true,
  smooth: true,
  mode: 'test',
  aim: { yaw: 0, pitch: 0 },
}
const STORE_KEY = 'spatialg2.settings'

function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}')
    return { ...DEFAULTS, ...s, aim: { ...DEFAULTS.aim, ...(s.aim ?? {}) } }
  } catch {
    return { ...DEFAULTS }
  }
}
function saveSettings() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(settings)) } catch { /* private window */ }
}

const settings = loadSettings()

const screenSetup = (): ScreenSetup => ({
  widthCm: settings.widthCm,
  cameraAboveTopCm: settings.cameraAboveTopCm,
  pxW: window.screen.width,
  pxH: window.screen.height,
})
const hudModel = (): HudModel => ({ hfovDeg: settings.hfovDeg, aim: settings.aim, eyeOffset: [0, 0, 0] })

// ── State ───────────────────────────────────────────────────────────────────

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const video = el<HTMLVideoElement>('video')

let face: FaceTracker | null = null
let pose: Pose | null = null
let rawPose: Pose | null = null
let landmarks: { x: number; y: number }[] | null = null
let lastVideoTime = -1
let lastFaceAt = 0
let inferMs = 0
const camStamps: number[] = []

// One Euro per channel, angles in degrees and position in cm. Same tuning for
// both to start with; split them if one feels laggier than the other.
const filters = new OneEuroBank<'yaw' | 'pitch' | 'roll' | 'x' | 'y' | 'z'>(() => new OneEuro(1.0, 0.05))

let seq = 0
let lastSentText = ''
let lastSentAt = 0
let lastFrameText = ' '
const sentAt = new Map<number, number>()
const stats = { rtt: 0, pushMs: 0, glassesFps: 0, toGlassesMs: 0, shown: 0, failed: 0, lastInput: '-', bridge: '-' }

const log: string[] = []
function note(msg: string) {
  log.unshift(`${new Date().toLocaleTimeString()}  ${msg}`)
  if (log.length > 40) log.pop()
  console.log('[tracker]', msg)
}

// ── Relay ───────────────────────────────────────────────────────────────────

const link = new RelayLink<ToTracker, ToGlasses>('tracker', onGlassesMessage, () => {})

const ema = (prev: number, v: number, k = 0.2) => (prev === 0 ? v : prev + k * (v - prev))

function onGlassesMessage(m: ToTracker) {
  const now = performance.now()
  switch (m.t) {
    case 'pong':
      stats.rtt = ema(stats.rtt, now - m.sentAt, 0.3)
      break
    case 'shown': {
      m.ok ? stats.shown++ : stats.failed++
      stats.pushMs = ema(stats.pushMs, m.pushMs)
      stats.glassesFps = m.fps
      const t = sentAt.get(m.seq)
      if (t !== undefined) stats.toGlassesMs = ema(stats.toGlassesMs, now - t)
      break
    }
    case 'status':
      stats.bridge = m.bridge + (m.created !== undefined ? ` (create=${m.created})` : '')
      note(`glasses: bridge ${stats.bridge}`)
      break
    case 'input':
      stats.lastInput = m.kind
      onInput(m.kind)
      break
  }
}

setInterval(() => link.send({ t: 'ping', id: Date.now(), sentAt: performance.now() }), 1000)

// ── Interaction ─────────────────────────────────────────────────────────────

function setMode(mode: Mode) {
  settings.mode = mode
  saveSettings()
  note(`mode → ${mode}`)
}

function cycleMode(dir: 1 | -1) {
  const i = MODES.indexOf(settings.mode)
  setMode(MODES[(i + dir + MODES.length) % MODES.length])
}

function captureAim() {
  if (!pose) { note('aim: no face — nothing captured'); return }
  const s = screenSetup()
  const target = screenPoint(s, s.pxW / 2, s.pxH / 2)
  settings.aim = aimAt(pose, hudModel(), target)
  saveSettings()
  note(`aim set: yaw ${settings.aim.yaw.toFixed(1)}°, pitch ${settings.aim.pitch.toFixed(1)}°`)
  setMode('world')
}

function onInput(kind: string) {
  switch (kind) {
    case 'click':
      if (settings.mode === 'aim') captureAim()
      else setMode('aim')
      break
    case 'scrollUp': cycleMode(-1); break
    case 'scrollDown': cycleMode(1); break
    case 'hold':
      settings.status = !settings.status
      saveSettings()
      break
    case 'double':
      note('glasses: double-tap (exit)')
      break
  }
}

// ── Tracking ────────────────────────────────────────────────────────────────

function smooth(p: Pose, tSec: number): Pose {
  if (!settings.smooth) return p
  const e = eulerFromRotation(p.R)
  const f = (k: Parameters<typeof filters.filter>[0], v: number) => filters.filter(k, v, tSec)
  return {
    R: rotationFromEuler({ yaw: f('yaw', e.yaw), pitch: f('pitch', e.pitch), roll: f('roll', e.roll) }),
    t: [f('x', p.t[0]), f('y', p.t[1]), f('z', p.t[2])],
  }
}

async function startCamera() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user' },
      audio: false,
    })
    video.srcObject = stream
    await video.play()
    const s = stream.getVideoTracks()[0].getSettings()
    note(`camera ${s.width}x${s.height} @ ${s.frameRate ?? '?'}fps`)
  } catch (e) {
    note(`camera failed: ${e} — open via http://localhost:4173 (a LAN IP is not a secure context)`)
  }
}

async function startFace() {
  try {
    face = await FaceTracker.create()
    note(`face landmarker ready (${face.delegate})`)
  } catch (e) {
    note(`face landmarker failed: ${e}`)
  }
}

// Detect once per NEW camera frame. video.currentTime advances between real
// frames, so polling it re-ran detection on duplicates (measured 85 "fps" from
// a 30 fps camera); requestVideoFrameCallback fires exactly once per frame.
const HAS_RVFC = 'requestVideoFrameCallback' in HTMLVideoElement.prototype
let newVideoFrame = false
function watchVideoFrames() {
  if (!HAS_RVFC) return
  const onFrame = () => { newVideoFrame = true; video.requestVideoFrameCallback(onFrame) }
  video.requestVideoFrameCallback(onFrame)
}

function track(now: number) {
  if (!face || video.readyState < 2) return
  if (HAS_RVFC) {
    if (!newVideoFrame) return
    newVideoFrame = false
  } else {
    if (video.currentTime === lastVideoTime) return
    lastVideoTime = video.currentTime
  }
  const r = face.detect(video, now)
  inferMs = ema(inferMs, r.inferMs)
  camStamps.push(now)
  while (camStamps.length && now - camStamps[0] > 2000) camStamps.shift()
  landmarks = r.landmarks
  if (r.matrix) {
    rawPose = poseFromMediaPipe(r.matrix, settings.depthScale)
    pose = smooth(rawPose, now / 1000)
    lastFaceAt = now
  } else if (now - lastFaceAt > 300) {
    pose = rawPose = null
    filters.reset()
  }
}

// ── Frames to the glasses ───────────────────────────────────────────────────

function statusText(): string {
  if (!settings.status) return ''
  const fps = stats.glassesFps ? `${stats.glassesFps.toFixed(1)}fps` : '-fps'
  return `${settings.mode}  ${fps}  push ${stats.pushMs.toFixed(0)}ms  ${pose ? '' : 'NO FACE'}`
}

function sendFrame(now: number) {
  lastFrameText = composeFrame(frameItems({
    mode: settings.mode,
    clock: Math.floor(now / 100),
    pose,
    hud: hudModel(),
    screen: screenSetup(),
    outsetCm: settings.outsetCm,
    outline: settings.outline,
    status: statusText(),
  }))
  // Unchanged frames are not re-sent, but a 1 s keepalive covers a phone that
  // reconnected and missed the last one.
  if (lastFrameText === lastSentText && now - lastSentAt < 1000) return
  seq++
  if (link.send({ t: 'frame', seq, text: lastFrameText })) {
    sentAt.set(seq, now)
    sentAt.delete(seq - 200)
    lastSentText = lastFrameText
    lastSentAt = now
  }
}

// ── Laptop-side drawing ─────────────────────────────────────────────────────

const overlay = el<HTMLCanvasElement>('overlay')
const octx = overlay.getContext('2d')!
const hudCanvas = el<HTMLCanvasElement>('hud')
const hctx = hudCanvas.getContext('2d')!
const lmCanvas = el<HTMLCanvasElement>('landmarks')
const lctx = lmCanvas.getContext('2d')!

/** Screen px → page px. Exact in fullscreen; approximate (browser chrome) otherwise. */
function screenToClient(sx: number, sy: number) {
  if (document.fullscreenElement) return { x: sx, y: sy }
  const side = (window.outerWidth - window.innerWidth) / 2
  const top = window.outerHeight - window.innerHeight - side
  return { x: sx - window.screenX - side, y: sy - window.screenY - top }
}

function drawOverlay() {
  const dpr = window.devicePixelRatio || 1
  if (overlay.width !== innerWidth * dpr || overlay.height !== innerHeight * dpr) {
    overlay.width = innerWidth * dpr
    overlay.height = innerHeight * dpr
  }
  octx.setTransform(dpr, 0, 0, dpr, 0, 0)
  octx.clearRect(0, 0, innerWidth, innerHeight)
  const s = screenSetup()

  if (settings.mode === 'aim') {
    const c = screenToClient(s.pxW / 2, s.pxH / 2)
    octx.strokeStyle = '#fbbf24'
    octx.lineWidth = 2
    for (const r of [6, 18, 34]) {
      octx.beginPath(); octx.arc(c.x, c.y, r, 0, Math.PI * 2); octx.stroke()
    }
    octx.beginPath()
    octx.moveTo(c.x - 50, c.y); octx.lineTo(c.x + 50, c.y)
    octx.moveTo(c.x, c.y - 50); octx.lineTo(c.x, c.y + 50)
    octx.stroke()
  }

  if (!pose) return
  const m = hudModel()
  const hit = hitScreenPlane(eyePosition(pose, m), displayForward(pose, m))
  if (!hit) return
  const px = screenPixel(s, hit)
  const c = screenToClient(px.sx, px.sy)
  octx.strokeStyle = '#38bdf8'
  octx.lineWidth = 3
  octx.beginPath(); octx.arc(c.x, c.y, 14, 0, Math.PI * 2); octx.stroke()
  octx.fillStyle = '#38bdf8'
  octx.beginPath(); octx.arc(c.x, c.y, 3, 0, Math.PI * 2); octx.fill()
}

function drawHudPreview() {
  hctx.fillStyle = '#000'
  hctx.fillRect(0, 0, SCREEN_W, SCREEN_H)
  hctx.strokeStyle = '#13261a'
  for (let r = 1; r < ROWS; r++) {
    hctx.beginPath(); hctx.moveTo(0, r * LINE_H + 0.5); hctx.lineTo(SCREEN_W, r * LINE_H + 0.5); hctx.stroke()
  }
  hctx.fillStyle = '#4ade80'
  hctx.font = '20px "Segoe UI Symbol", "Segoe UI", system-ui, sans-serif'
  hctx.textBaseline = 'middle'
  for (const g of layoutFrame(lastFrameText)) hctx.fillText(g.ch, g.x, g.y + LINE_H / 2)
}

function drawLandmarks() {
  const w = video.videoWidth, h = video.videoHeight
  if (!w) return
  if (lmCanvas.width !== w) { lmCanvas.width = w; lmCanvas.height = h }
  lctx.clearRect(0, 0, w, h)
  if (!landmarks) return
  lctx.fillStyle = '#38bdf8'
  for (const p of landmarks) lctx.fillRect(p.x * w - 1, p.y * h - 1, 2, 2)
}

const f1 = (v: number) => (v >= 0 ? '+' : '') + v.toFixed(1)

function renderPanel(now: number) {
  const camFps = camStamps.length > 1 ? (camStamps.length - 1) / ((now - camStamps[0]) / 1000) : 0
  if (pose) {
    const e = eulerFromRotation(pose.R)
    el('yaw').textContent = `${f1(e.yaw)}°`
    el('pitch').textContent = `${f1(e.pitch)}°`
    el('roll').textContent = `${f1(e.roll)}°`
    el('pos').textContent = `${f1(pose.t[0])}  ${f1(pose.t[1])}  ${pose.t[2].toFixed(1)}`
  }
  el('face').textContent = pose ? 'tracking' : face ? 'no face' : 'loading model…'
  el('face').className = pose ? 'ok' : 'bad'
  el('camfps').textContent = camFps.toFixed(1)
  el('infer').textContent = `${inferMs.toFixed(1)} ms${face ? ` (${face.delegate})` : ''}`

  el('relay').textContent = link.state
  el('relay').className = link.state === 'open' ? 'ok' : 'bad'
  el('peers').textContent = `${link.peers.glasses} glasses`
  el('peers').className = link.peers.glasses > 0 ? 'ok' : 'bad'
  el('bridge').textContent = stats.bridge
  el('rtt').textContent = link.peers.glasses ? `${stats.rtt.toFixed(0)} ms` : '-'
  el('push').textContent = `${stats.pushMs.toFixed(0)} ms`
  el('gfps').textContent = stats.glassesFps.toFixed(1)
  el('toglasses').textContent = `${stats.toGlassesMs.toFixed(0)} ms`
  el('shown').textContent = `${stats.shown} ok / ${stats.failed} failed`
  el('input').textContent = stats.lastInput
  el('bytes').textContent = `${byteLength(lastFrameText)} B · #${seq}`
  el('aimval').textContent = `yaw ${f1(settings.aim.yaw)}°  pitch ${f1(settings.aim.pitch)}°`
  for (const m of MODES) el(`mode-${m}`).classList.toggle('active', settings.mode === m)
  el('log').textContent = log.join('\n')
}

// ── Settings form ───────────────────────────────────────────────────────────

const NUMERIC: (keyof Settings)[] = ['widthCm', 'cameraAboveTopCm', 'depthScale', 'hfovDeg', 'outsetCm']
const BOOLEAN: (keyof Settings)[] = ['outline', 'status', 'smooth']

function bindSettings() {
  for (const k of NUMERIC) {
    const input = el<HTMLInputElement>(`set-${k}`)
    input.value = String(settings[k])
    input.addEventListener('change', () => {
      const v = parseFloat(input.value)
      if (Number.isFinite(v)) { (settings[k] as number) = v; saveSettings() }
    })
  }
  for (const k of BOOLEAN) {
    const input = el<HTMLInputElement>(`set-${k}`)
    input.checked = settings[k] as boolean
    input.addEventListener('change', () => { (settings[k] as boolean) = input.checked; saveSettings() })
  }
  for (const m of MODES) el(`mode-${m}`).addEventListener('click', () => setMode(m))
  el('btn-aim-reset').addEventListener('click', () => { settings.aim = { yaw: 0, pitch: 0 }; saveSettings(); note('aim reset') })
  el('btn-full').addEventListener('click', toggleFullscreen)
  el('btn-cam').addEventListener('click', () => void startCamera())
}

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen()
}

document.addEventListener('keydown', e => {
  if ((e.target as HTMLElement).tagName === 'INPUT') return
  if (e.code === 'Space') { e.preventDefault(); onInput('click') }
  else if (e.key === 'f') toggleFullscreen()
  else if (e.key === 'o') { settings.outline = !settings.outline; el<HTMLInputElement>('set-outline').checked = settings.outline; saveSettings() }
  else if (e.key === 's') { settings.status = !settings.status; el<HTMLInputElement>('set-status').checked = settings.status; saveSettings() }
  else if (e.key >= '1' && e.key <= String(MODES.length)) setMode(MODES[Number(e.key) - 1])
})

// ── Main loop ───────────────────────────────────────────────────────────────

let lastPanel = 0
function frame() {
  const now = performance.now()
  track(now)
  sendFrame(now)
  drawOverlay()
  drawHudPreview()
  if (now - lastPanel > 100) {
    lastPanel = now
    drawLandmarks()
    renderPanel(now)
  }
  requestAnimationFrame(frame)
}

bindSettings()
watchVideoFrames()
note('starting camera + face landmarker…')
void startCamera()
void startFace()
requestAnimationFrame(frame)
