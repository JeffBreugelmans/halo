/**
 * TRACKER — runs in a laptop browser tab (http://localhost:4173/tracker.html).
 *
 * webcam → MediaPipe face transform → head pose in the screen frame →
 * filtered (+ optional prediction) → HUD frame for the current mode → relay →
 * phone → glasses.
 *
 * Also draws, on the laptop itself: the stage (a world map or a long document
 * that the glasses then extend), a head cursor (where the display's centre ray
 * hits the screen), the aim/calibration target, the HUD footprint, a preview of
 * the exact frame the glasses were sent, and a front-on "wall" map of
 * everything world-locked. Run it fullscreen (F) so screen pixels = page
 * pixels; H hides the side panel for filming.
 */
import { FaceTracker } from './face'
import { HandTracker } from './handTracker'
import { HandGestures, describeHands, type HandGesture } from './hands'
import { CONTROL_BOOLS, CONTROL_NUMS, checkControl, isControlAction, type ControlAction, type HaloControls } from '../shared/controls'
import { OneEuro, OneEuroBank, Predictor } from './filter'
import {
  eulerFromRotation, normalize, poseFromMediaPipe, rotationFromEuler, sub, yawPitchFromDir, type Pose, type Vec3,
} from '../shared/math'
import { LINE_H, ROWS, SCREEN_H, SCREEN_W, byteLength, composeFrame, layoutFrame, type HudItem } from '../shared/hud'
import { ICON_BOX, drawIcon } from '../shared/icons'
import { RelayLink, sessionStore } from '../shared/link'
import { HALO_ASSIST_PATH, HALO_ITEMS_PATH, HALO_LINK_PATH, HALO_OUTCOME_PATH, HALO_STT_PATH, LINK_SOURCES, type ExtItem, type Gaze, type LinkSource, type LinkState, type GlassesInput, type HaloItems, type HaloPush, type InputSource, type Notify, type ToGlasses, type ToTracker, type FromPairing, type PairRequest } from '../shared/protocol'
import {
  aimAt,
  hudRay, displayForward, eyePosition, focalPx, hitScreenPlane, hudFootprint, poseLookingAt, projectToHud, screenPixel, screenPoint,
  type HudModel, type ScreenSetup,
} from './geometry'
import { MODES, frameItems, type Mode } from './frames'
import { FocusTracker, spaceFrame, type Panel } from './space'
import { DEMO_NOTES, FocusTimer, Inbox, Notes, clockContent } from './content'
import { drawMap, fromClient, loadLand, mapHudItems, panBy, zoomAt, type MapView } from './map'
import type { City } from './cities'
import { docHudItems, markdownToHtml, noteLines, termsIn, type DocGeom } from './doc'
import { CALIB_POINTS, PoseHistory, glyphCentre, judgeCalibration, solveCalibration, type CalibSample } from './calib'
import { route } from './routing'
import { DWELL_MS, HANDOFF_MS, HIT_DEG, Halo, sightPoint, type AssistFn } from './halo'
import { previewLayout, roomBounds, roomView } from './previewRoom'
import { MockFeed, SCRIPTS, scriptById } from './haloSources'
import { HeadGestures } from './gesture'
import { NOD_MEASURE, NodDetector, nodConfig, tuneFromNod, type NodTune } from './nod'
import { Grab, type GrabCard, type GrabDo } from './grab'
import { IMU_PACE, ImuGestures } from './imuGesture'
import planMd from '../../docs/PLAN.md?raw'
import readmeMd from '../../README.md?raw'
import { drawHudStill, stillName } from '../capture/compose'
import './tracker.css'

// ── Which relay, pairing and preview ────────────────────────────────────────
// The tracker usually runs on the dev server that hosts the relay, so every
// path is relative. Hosted elsewhere (jeffxr.pages.dev/halo/app, npm run build:web) it
// talks to the relay named by ?relay=, the address saved in the pairing card,
// or the build's default (VITE_HALO_RELAY). ?preview runs it with no relay
// and no keys at all: sample cards, the HUD on screen, nothing leaves the page.

const QUERY = new URLSearchParams(location.search)
/** ?preview, ?preview=1 (jeffxr.pages.dev/halo's button); ?preview=0 is off. */
const PREVIEW = QUERY.has('preview') && !/^(0|false|no)$/i.test(QUERY.get('preview') ?? '')
const RELAY_KEY = 'spatialg2.relay'

/** "localhost:4173" / "https://x.ts.net/" → "http(s)://host[:port]", or '' if unusable. */
function cleanRelay(s: string): string {
  const t = s.trim()
  if (!t) return ''
  try {
    const u = new URL(/^https?:\/\//.test(t) ? t : `http://${t}`)
    return `${u.protocol}//${u.host}`
  } catch { return '' }
}
function pickRelay(): string {
  const q = new URLSearchParams(location.search).get('relay')
  let saved = ''
  try { saved = localStorage.getItem(RELAY_KEY) ?? '' } catch { /* private mode */ }
  return cleanRelay(q ?? '') || cleanRelay(saved) || cleanRelay(import.meta.env.VITE_HALO_RELAY ?? '')
}
const RELAY = pickRelay()
const pairToken = sessionStore(RELAY)

/** fetch() against the relay's server; in preview, an offline answer without touching the network. */
function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  if (PREVIEW) return Promise.resolve(new Response(JSON.stringify({ offline: true, error: 'preview' }), { status: 503, headers: { 'Content-Type': 'application/json' } }))
  return fetch(`${RELAY}${path}`, init)
}

// ── Settings (persisted per browser; all of it is re-enterable) ──────────────

interface Settings {
  widthCm: number
  cameraAboveTopCm: number
  depthScale: number
  hfovDeg: number
  outsetCm: number
  panelGapCm: number
  leadMs: number
  outline: boolean
  status: boolean
  smooth: boolean
  footprint: boolean
  sim: boolean
  /** Halo: nod = yes on an open card (webcam head pose). */
  gestures: boolean
  /** Halo: webcam hand gestures on an open card or list: thumbs-up = yes, point and swipe = dismiss / move (hands.ts). */
  haloHands: boolean
  /** Halo demo timeline (haloSources.ts SCRIPTS). */
  haloScript: string
  /** Halo first-run setup done (or skipped). */
  haloOnboarded: boolean
  /** Halo focus mode: hold non-urgent items while he is busy on the laptop. */
  haloFocus: boolean
  /** Halo stays in Roam (the stacked list, webcam ignored); unticked, Desk whenever the webcam sees a face. Key kept from "ring only" so saved setups keep working. */
  haloRingOnly: boolean
  /** Halo without head tracking: nod down / chin up from the glasses' IMU (ring still works). */
  haloImu: boolean
  /** Halo: the open card's slot as pixel art in the HUD's top right corner (an image container). */
  haloCornerIcon: boolean
  /**
   * Halo: an icon opens within this many degrees of the sight point, each way
   * (a square; halo.ts HIT_DEG). Was haloOpenDeg, sideways only with 0.6 of it
   * up/down; renamed on 2026-11-27 so a saved 4 or 5 doesn't become a huge square.
   */
  haloBoxDeg: number
  /** Halo: hold an icon in the open zone this long to open it (halo.ts DWELL_MS). */
  haloHoldMs: number
  /** Halo: rows fly from the away list to their icons when the face is found, this long (halo.ts HANDOFF_MS); 0 = instant. */
  haloHandoffMs: number
  /**
   * Halo: the natural line of sight relative to the head (halo.ts Sight), from
   * setup's "look at the middle of your screen" tap once the aim is measured.
   * Null: the open zone sits at the display centre.
   */
  haloSight: { yaw: number; pitch: number } | null
  /** Halo: icons Jeff moved in arrange mode, slot id → [x, y] cm in the screen frame. */
  haloIcons: Record<string, [number, number]>
  /** His nod, measured in Halo setup ("nod once"); null = NOD_DEFAULTS. */
  nodTune: NodTune | null
  mode: Mode
  aim: HudModel['aim']
  /**
   * Where `aim` came from. 'aim' / 'calib' measured where the display points;
   * 'halo' assumed it from Halo setup (the display centre = where he looks);
   * 'none' is the default. Halo setup keeps a measured aim and records the sight
   * line instead.
   */
  aimFrom: 'none' | 'aim' | 'calib' | 'halo'
  pins: Vec3[]
  map: MapView
}

const DEFAULTS: Settings = {
  widthCm: 30,
  cameraAboveTopCm: 1,
  depthScale: 1,
  // A guess, not a measured G2 number. Calibration (calib mode) replaces it.
  hfovDeg: 25,
  outsetCm: 1.5,
  panelGapCm: 10,
  leadMs: 0,
  outline: false,
  // The HUD's bottom row of mode / fps / push ms. Off since 2026-11-27 (Jeff:
  // performance is fine); the side panel shows the same numbers. S toggles it.
  status: false,
  smooth: true,
  footprint: true,
  sim: false,
  gestures: true,
  haloHands: true,
  haloScript: 'tour',
  haloOnboarded: false,
  haloFocus: true,
  haloRingOnly: false,
  haloImu: true,
  haloCornerIcon: true,
  haloBoxDeg: HIT_DEG,
  haloHoldMs: DWELL_MS,
  haloHandoffMs: HANDOFF_MS,
  haloSight: null,
  haloIcons: {},
  nodTune: null,
  mode: 'test',
  aim: { yaw: 0, pitch: 0, roll: 0 },
  aimFrom: 'none',
  pins: [],
  map: { lon: 10, lat: 35, zoom: 2.2 },
}
const STORE_KEY = 'spatialg2.settings'
const NOTES_KEY = 'spatialg2.notes'

function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}')
    const merged = { ...DEFAULTS, ...s, aim: { ...DEFAULTS.aim, ...(s.aim ?? {}) }, map: { ...DEFAULTS.map, ...(s.map ?? {}) } }
    if (!MODES.includes(merged.mode)) merged.mode = DEFAULTS.mode
    // Calibration no longer fits a roll (calib.ts); drop one an older calibration saved.
    merged.aim.roll = 0
    delete merged.haloOpenDeg // the old, wide zone's setting (now haloBoxDeg)
    return merged
  } catch {
    return { ...DEFAULTS }
  }
}
function saveSettings() {
  if (PREVIEW) return // a look around shouldn't change the real setup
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
/** The pose everything draws with: filtered, then predicted if leadMs > 0. */
let pose: Pose | null = null
let rawPose: Pose | null = null
let landmarks: { x: number; y: number }[] | null = null
let lastVideoTime = -1
let lastFaceAt = 0
let inferMs = 0
const camStamps: number[] = []
/** Filtered (unpredicted) poses, for calibration taps. */
const history = new PoseHistory()

// One Euro per channel, angles in degrees and position in cm. Same tuning for
// both to start with; split them if one feels laggier than the other.
const filters = new OneEuroBank<'yaw' | 'pitch' | 'roll' | 'x' | 'y' | 'z'>(() => new OneEuro(1.0, 0.05))
const predictors = { yaw: new Predictor(), pitch: new Predictor() }

let seq = 0
let lastSentText = ''
let lastSentAt = 0
let lastFrameText = ' '
const sentAt = new Map<number, number>()
const stats = { rtt: 0, pushMs: 0, glassesFps: 0, toGlassesMs: 0, shown: 0, failed: 0, lastInput: '-', bridge: '-' }

// World content
const focus = new FocusTracker()
const inbox = new Inbox()
const timer = new FocusTimer()
const notes = new Notes(loadNotes())
let layer: HudItem[] = []
/** The corner icon the HUD should show now (halo's open card), and the last one sent; undefined = send again. */
let haloIcon: string | null = null
let sentIcon: string | null | undefined
/** Whether the phone knows a Halo card is open (a double-tap then closes it instead of exiting). */
let sentCard: boolean | undefined
let iconState = 'not used yet'
let panels: Panel[] = []
let gazeCity: City | null = null

// Halo. Claude is reached through the dev server, which holds the key.
const assistFn: AssistFn = async r => {
  const res = await apiFetch(HALO_ASSIST_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r) })
  return res.json()
}
const halo = new Halo(assistFn, new MockFeed())
halo.feed?.use(settings.haloScript)
/** Slot → live source name (from the server), shown in the side panel. */
let haloSources: Record<string, string> = {}

/**
 * A live item. A /halo/ask item (Claude Code, the Spark) takes its slot over
 * from the scripts; Telegram and Discord items only do when HALO_LIVE_SLOTS
 * lists their slot (the server says so in /halo/items), so the demo-video
 * script can keep its staged chat and events while the bots are running.
 */
function addLive(x: ExtItem) {
  if (x.source === 'ask' || haloSources[x.slot]) {
    halo.goLive(x.slot)
    if (!haloSources[x.slot]) haloSources = { ...haloSources, [x.slot]: x.source }
  }
  halo.add({ id: x.id, slot: x.slot, from: x.from, via: x.via, text: x.text, meta: x.meta, choices: x.choices, live: x.source, at: performance.now() })
}

/** Live items still waiting on the server, and which slots have a live source. */
async function fetchHaloItems() {
  try {
    const r = await apiFetch(HALO_ITEMS_PATH)
    if (!r.ok) return
    const j = (await r.json()) as HaloItems
    haloSources = j.sources
    for (const l of j.links ?? []) serverLinks[l.slot] = l
    for (const slot of Object.keys(j.sources)) halo.goLive(slot)
    for (const x of j.items) addLive(x)
    refreshLinks()
    halo.relabelSplash()
  } catch { /* preview without the dev server: mocks only */ }
}

/** Links made from the panel (POST /halo/link), as the server last reported them. */
const serverLinks: Record<string, LinkState> = {}

/**
 * What fills each slot, for the icons and the launch line: a link made in the
 * panel, else a live source, else the demo script if it has items there.
 */
function refreshLinks() {
  const script = halo.feed?.script.items ?? []
  halo.setLinks(Object.fromEntries(halo.slots.map(d => {
    const l = serverLinks[d.id]
    if (l) return [d.id, { source: l.source, state: l.state }]
    if (haloSources[d.id]) return [d.id, { source: haloSources[d.id], state: 'connected' as const }]
    return [d.id, script.some(s => s.slot === d.id) ? { source: 'demo', state: 'connected' as const } : null]
  })))
}

/** A slot was linked (by this panel or another tracker's): update the slot and light its icon. */
function onLink(l: LinkState) {
  serverLinks[l.slot] = l
  if (l.source === 'demo' || l.state === 'missing') {
    const { [l.slot]: _gone, ...rest } = haloSources
    haloSources = rest
    halo.feed?.live.delete(l.slot)
  } else {
    haloSources = { ...haloSources, [l.slot]: l.source }
    halo.goLive(l.slot)
  }
  halo.link(l.slot, { source: l.source, state: l.state }, performance.now())
  showLink(l)
  note(`halo: ${l.slot} → ${l.source} (${l.state}): ${l.detail}`)
}

function showLink(l: LinkState) {
  if (el<HTMLSelectElement>('halo-link-slot').value !== l.slot) return
  el('halo-link-state').textContent = `${l.state} · ${l.detail}`
  el('halo-link-how').textContent = l.how ?? ''
}

async function linkSlot(slot: string, source: LinkSource) {
  el('halo-link-state').textContent = 'linking...'
  try {
    const r = await apiFetch(HALO_LINK_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slot, source }) })
    const j = await r.json()
    if (!r.ok) { el('halo-link-state').textContent = j.error ?? `error ${r.status}`; return }
    showLink(j as LinkState)
  } catch (e) {
    el('halo-link-state').textContent = `no dev server: ${e}`
  }
}

/**
 * Setup's first step: he looks at the middle of the screen the way he normally
 * would, and taps. With a measured aim (aim mode or calibration) that is where
 * his natural line of sight runs, relative to his head: keep the aim, record
 * the sight line, and Halo's open zone moves to where it crosses the display.
 * Without one, as before: take the display centre to be where he looks.
 */
halo.onAim = () => {
  const p = history.around(performance.now())
  if (!p) { note('halo setup: no face, look at the screen and tap again'); return false }
  const dir = aimAt(p, hudModel(), centreTarget())
  if (settings.aimFrom === 'aim' || settings.aimFrom === 'calib') {
    settings.haloSight = { yaw: dir.yaw, pitch: dir.pitch }
    const at = sightPoint(hudModel(), settings.haloSight)
    note(`halo setup: sight line yaw ${dir.yaw.toFixed(1)}°, pitch ${dir.pitch.toFixed(1)}° (aim kept); open zone at ${Math.round(at.x)},${Math.round(at.y)} px`)
  } else {
    settings.aim = dir
    settings.aimFrom = 'halo'
    settings.haloSight = null
    note(`halo setup: aim set (yaw ${settings.aim.yaw.toFixed(1)}°, pitch ${settings.aim.pitch.toFixed(1)}°); calibrate first to keep the real aim`)
  }
  saveSettings()
  return true
}
halo.onSetupDone = skipped => {
  settings.haloOnboarded = true
  saveSettings()
  note(`halo setup ${skipped ? 'skipped' : 'done'}`)
}

// Arrange mode: icons Jeff moved stay where he dropped them.
halo.setCustom(settings.haloIcons)
halo.onArranged = (id, at) => {
  settings.haloIcons = { ...settings.haloIcons, [id]: [Math.round(at[0] * 10) / 10, Math.round(at[1] * 10) / 10] }
  saveSettings()
  note(`halo: ${id} moved to x ${at[0].toFixed(1)}, y ${at[1].toFixed(1)} cm`)
}

function toggleArrange() {
  const now = performance.now()
  if (settings.mode !== 'halo') setMode('halo')
  if (halo.arranging) halo.endArrange(now)
  else halo.startArrange(now)
}

/** Halo setup again from the start (the side panel's "run setup again", U, the phone). */
function runSetup() {
  settings.haloOnboarded = false
  saveSettings()
  if (settings.mode !== 'halo') setMode('halo')
  restartHalo()
}

/** An action from the phone page's Halo controls. */
function runControl(a: ControlAction) {
  note(`phone or glasses menu: ${a}`)
  if (a === 'halo') setMode('halo')
  else if (a === 'arrange') toggleArrange()
  else if (a === 'setup') runSetup()
  else resetIconPositions()
}

// ── Phone controls ──────────────────────────────────────────────────────────
// The phone page gets Halo's main settings (src/shared/controls.ts), so this
// page can stay in a background tab. Sent when something changes, and again
// when a phone connects. Timers still run (slower) while the tab is hidden.

let controlsSent = ''
let controlsPeers = 0

function controlsNow(): HaloControls {
  const values = {} as HaloControls['values']
  for (const k of CONTROL_BOOLS) values[k] = settings[k] as boolean
  for (const k of Object.keys(CONTROL_NUMS) as (keyof typeof CONTROL_NUMS)[]) values[k] = settings[k] as number
  const waiting = halo.describe().reduce((n, d) => n + d.pending, 0)
  return { mode: settings.mode, arranging: halo.arranging, waiting, values }
}

function syncControls() {
  const peers = link.peers.glasses
  if (!peers || link.state !== 'open') { controlsPeers = 0; return }
  const c = controlsNow()
  const json = JSON.stringify(c)
  if (json === controlsSent && peers <= controlsPeers) return
  controlsSent = json
  controlsPeers = peers
  link.send({ t: 'controls', c })
}
setInterval(syncControls, 300)

function resetIconPositions() {
  settings.haloIcons = {}
  halo.setCustom({})
  saveSettings()
  note('halo: icon positions reset to the default layout')
}

halo.onResolve = (item, outcome) => {
  if (!item.live) return
  void apiFetch(HALO_OUTCOME_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: item.id, outcome }) })
    .then(r => r.json() as Promise<{ delivered?: boolean }>)
    .then(j => note(j.delivered ? `halo: answer sent to ${item.live}` : `halo: ${item.live} item had already gone`))
    .catch(e => note(`halo: could not reach the server for ${item.live}: ${e}`))
}
let haloStarted = false
const gestures = new HeadGestures(undefined, nodConfig(settings.nodTune))
/** Setup's "nod once": loose settings, so any nod-shaped move is measured. */
const nodMeasure = new NodDetector(NOD_MEASURE)
/**
 * Glasses-only gestures. The IMU stream is asked for only while halo has no
 * head tracking (ring only, or no face for IMU_AFTER_MS), so it never competes
 * with frame pushes for Bluetooth when the webcam is doing the work.
 */
const imuGestures = new ImuGestures()
const IMU_AFTER_MS = 1000, IMU_OFF_AFTER_MS = 3000
let imuAsked = false
let imuLastAt = -Infinity
let noPoseSince: number | null = null
let poseSince: number | null = null
let imuState = '-'
let haloNotifyN = 0
/** Where the glasses mic stands, for the side panel. */
let micState = '-'
/** Last Claude answer: where it came from. */
let lastAssist = '-'
let gazeClient: { x: number; y: number } | null = null
/** Mouse position in screen px, for the simulated head. */
let mouseScreen: { sx: number; sy: number } | null = null
/** Preview only: the point on the screen plane the mouse is on in the room view (cm, S). */
let mouseRoom: Vec3 | null = null

// Calibration. Taps survive leaving calib mode (a stray swipe must not throw
// them away); they are cleared when a fit completes or via the Setup button.
let calibSamples: CalibSample[] = []
/** Shown on the glasses' calibration screen until `until` (performance.now ms). */
let calibMsg: { text: string; until: number } | null = null

const log: string[] = []
function note(msg: string) {
  log.unshift(`${new Date().toLocaleTimeString()}  ${msg}`)
  if (log.length > 40) log.pop()
  console.log('[tracker]', msg)
}

function loadNotes(): string {
  try { return localStorage.getItem(NOTES_KEY) ?? DEMO_NOTES } catch { return DEMO_NOTES }
}

// ── Relay ───────────────────────────────────────────────────────────────────
// Pairing state is declared before the link: RelayLink's constructor connects
// at once and reports 'connecting' (or 'closed' in preview) through onState
// before `link` exists. Reading `link` or these lets from that first callback
// threw "Cannot access before initialization" and stopped the whole tracker
// (found by npm run smoke on the laptop, 2026-11-26).

let relayEverOpen = false
let pairState: 'home' | 'paired' | 'unpaired' | null = null
let pairMsg = ''
let pairDismissed = false
const PAIR_GRACE_MS = 4000
const loadedAt = performance.now()
let linkReady = false

const link = new RelayLink<ToTracker | Notify | HaloPush | FromPairing, ToGlasses | Gaze | PairRequest>('tracker', onGlassesMessage, s => {
  if (s === 'open') { relayEverOpen = true; void fetchHaloItems() }
  if (linkReady) renderPairing()
}, PREVIEW ? null : RELAY, pairToken.get)
linkReady = true

// ── Pairing ─────────────────────────────────────────────────────────────────
// On the laptop the relay puts this page in `home` with no code. Hosted
// elsewhere, or with HALO_PAIRING=on, it waits for the code the glasses show.

function onPairing(m: FromPairing) {
  switch (m.t) {
    case 'pairState':
      pairState = m.state
      if (m.state !== 'unpaired') pairMsg = ''
      break
    case 'paired':
      pairToken.set(m.token)
      pairMsg = 'paired'
      note('pairing: paired with the glasses')
      link.reconnect()
      break
    case 'unpaired':
      pairToken.set(null)
      note('pairing: unpaired')
      break
    case 'pairError':
      pairMsg = m.error
      note(`pairing: ${m.error}`)
      break
  }
  renderPairing()
}

function sendPairCode() {
  const input = el<HTMLInputElement>('pair-input')
  const code = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (code.length !== 6) { pairMsg = 'the code on the glasses has 6 letters and digits'; renderPairing(); return }
  pairMsg = link.send({ t: 'pair', code }) ? 'checking…' : 'not connected to the relay yet'
  input.value = ''
  renderPairing()
}

function saveRelay(v: string) {
  const r = cleanRelay(v)
  try { r ? localStorage.setItem(RELAY_KEY, r) : localStorage.removeItem(RELAY_KEY) } catch { /* ignore */ }
  const u = new URL(location.href)
  u.searchParams.delete('relay')
  location.href = u.toString()
}

function enterPreview() { location.href = `${location.pathname}?preview` }

/** The panel's pairing line and, when this page can't work yet, the pairing card over everything. */
function renderPairing() {
  const where = RELAY || location.host
  el('pair-status').textContent = PREVIEW ? 'preview (no relay)'
    : link.state !== 'open' ? `no relay at ${where}`
      : pairState === 'home' ? 'this laptop, no code needed' : pairState === 'paired' ? 'paired with glasses' : pairState === 'unpaired' ? 'not paired' : '…'
  el('btn-unpair').hidden = pairState !== 'paired' || link.state !== 'open'
  const noRelay = !relayEverOpen && link.state !== 'open' && performance.now() - loadedAt > PAIR_GRACE_MS
  const show = !PREVIEW && !pairDismissed && (noRelay || (link.state === 'open' && pairState === 'unpaired'))
  el('pair-overlay').hidden = !show
  if (!show) return
  el('pair-title').textContent = noRelay ? 'No Halo relay found' : 'Link your glasses'
  el('pair-why').textContent = noRelay
    ? `Nothing answers at ${where}. Start Halo on the laptop (npm run dev), set the address below, or try the preview.`
    : 'Open Halo on your glasses. The glasses and your phone show a 6-character code: type it here.'
  el('pair-form').hidden = noRelay
  el('pair-msg').textContent = pairMsg
  el<HTMLInputElement>('relay-input').placeholder = RELAY || location.origin
}
setInterval(renderPairing, 1000)

function bindPairing() {
  el('btn-pair').addEventListener('click', sendPairCode)
  el<HTMLInputElement>('pair-input').addEventListener('keydown', e => { if (e.key === 'Enter') sendPairCode(); e.stopPropagation() })
  el<HTMLInputElement>('relay-input').addEventListener('keydown', e => { if (e.key === 'Enter') saveRelay((e.target as HTMLInputElement).value); e.stopPropagation() })
  el('btn-relay').addEventListener('click', () => saveRelay(el<HTMLInputElement>('relay-input').value))
  el('btn-preview').addEventListener('click', enterPreview)
  el('btn-preview2').addEventListener('click', enterPreview)
  el('btn-pair-close').addEventListener('click', () => { pairDismissed = true; renderPairing() })
  el('btn-pair-open').addEventListener('click', () => { pairDismissed = false; if (pairState !== 'unpaired') pairMsg = 'pairing needs glasses that show a code'; renderPairing(); el('pair-overlay').hidden = false })
  el('btn-unpair').addEventListener('click', () => { link.send({ t: 'unpair' }); pairToken.set(null) })
  if (PREVIEW) startPreview()
}

/** No relay, no keys: halo with the tour script, the HUD drawn big on the page, the mouse as the head if the camera says no. */
function startPreview() {
  document.body.classList.add('preview')
  el('preview-banner').hidden = false
  document.body.appendChild(el('hud'))
  settings.haloOnboarded = true
  settings.haloScript = 'tour'
  setBool('sim', true)
  // ?mode=halo (the Halo page's Try preview link) may have started Halo already,
  // with first-run setup; start it again now that this is a preview.
  if (settings.mode !== 'halo') setMode('halo')
  else restartHalo()
  el('btn-preview-cam').addEventListener('click', () => {
    setBool('sim', false)
    wantCamera()
    el('btn-preview-cam').hidden = true
  })
  note('preview: no relay, no keys; sample cards only')
}

const ema = (prev: number, v: number, k = 0.2) => (prev === 0 ? v : prev + k * (v - prev))

function onGlassesMessage(m: ToTracker | Notify | HaloPush | FromPairing) {
  if (m.t === 'pairState' || m.t === 'paired' || m.t === 'unpaired' || m.t === 'pairError' || m.t === 'pairCode') { onPairing(m as FromPairing); return }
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
      // A (re)connected glasses page starts with its IMU off: ask again if needed.
      imuAsked = false
      sentIcon = undefined
      sentCard = undefined
      stats.bridge = m.bridge + (m.created !== undefined ? ` (create=${m.created})` : '')
      note(`glasses: bridge ${stats.bridge}`)
      break
    case 'input':
      stats.lastInput = `${m.kind} (${m.source ?? '?'})`
      onInput(m.kind, m.source ?? 'unknown')
      break
    case 'notify':
      if (m.slot && halo.slots.some(s => s.id === m.slot)) {
        halo.add({ id: `n${++haloNotifyN}`, slot: m.slot, from: m.from, text: m.text, at: now })
        note(`notify to halo ${m.slot} from ${m.from}: ${m.text}`)
        break
      }
      inbox.push({ from: m.from, text: m.text, at: Date.now() })
      note(`notify from ${m.from}: ${m.text}`)
      break
    case 'haloItem':
      addLive(m.item)
      note(`halo: ${m.item.source} → ${m.item.slot}: ${m.item.text.slice(0, 60)}`)
      break
    case 'haloGone':
      halo.remove(m.id, now, m.why)
      break
    case 'haloTake':
      startTake(m.script)
      note('halo: take started remotely')
      break
    case 'haloLink':
      onLink(m.link)
      break
    case 'haloActivity':
      if (m.focus === undefined) halo.activity(now)
      else { setBool('haloFocus', m.focus); note(`halo: focus mode ${m.focus ? 'on' : 'off'} (remote)`) }
      break
    case 'mic':
      micState = m.on ? (m.ok ? 'listening (glasses)' : 'failed to open') : `closed · ${m.bytes ?? 0} B${m.bytesPerSec ? ` · ${Math.round(m.bytesPerSec)} B/s` : ''}`
      note(`glasses mic ${micState}`)
      if (m.on && !m.ok) { halo.talkEnd(); void halo.speech(null, now, 'mic failed') }
      break
    case 'imu': {
      imuLastAt = now
      // Only while the webcam isn't tracking; with a face, the webcam's nod and shake answer.
      if (settings.mode !== 'halo' || !(settings.haloRingOnly || !pose)) break
      const g = imuGestures.push({ t: m.at, x: m.x, y: m.y, z: m.z })
      if (g && halo.imuGesture(g, now)) note(`halo: ${g === 'down' ? 'nod down' : 'chin up'} (glasses IMU)`)
      break
    }
    case 'iconState':
      iconState = m.ok ? `ok (${m.slot ?? 'cleared'})` : `failed: ${m.error ?? '?'}${m.off ? ', off until the glasses page reloads' : ''}`
      if (!m.ok) note(`glasses corner icon ${iconState}`)
      break
    case 'setControl': {
      const c = checkControl(m.key, m.value)
      if (!c) { note(`phone: ignored setting ${String(m.key)}`); break }
      if (typeof c.value === 'boolean') setBool(c.key as (typeof BOOLEAN)[number], c.value)
      else setNum(c.key as (typeof NUMERIC)[number], c.value)
      note(`phone: ${c.key} ${c.value}`)
      break
    }
    case 'controlAction':
      if (isControlAction(m.action)) runControl(m.action)
      break
    case 'imuState':
      imuState = m.on ? (m.ok ? 'on, waiting for samples' : `unavailable${m.error ? `: ${m.error}` : ''}, ring input only`) : 'off'
      note(`glasses imu ${imuState}`)
      if (m.on && !m.ok) imuAsked = false
      break
    case 'speech':
      note(m.text ? `heard: ${m.text}` : `speech failed: ${m.error ?? '?'}`)
      void haloSpeech(m.text ?? null, m.error)
      break
  }
}

setInterval(() => link.send({ t: 'ping', id: Date.now(), sentAt: performance.now() }), 1000)

// ── Interaction ─────────────────────────────────────────────────────────────

function setMode(mode: Mode) {
  if (mode === 'halo' && !haloStarted) restartHalo()
  settings.mode = mode
  saveSettings()
  showStage()
  note(`mode → ${mode}`)
}

function cycleMode(dir: 1 | -1) {
  const i = MODES.indexOf(settings.mode)
  setMode(MODES[(i + dir + MODES.length) % MODES.length])
}

const centreTarget = () => {
  const s = screenSetup()
  return screenPoint(s, s.pxW / 2, s.pxH / 2)
}

function captureAim() {
  const p = history.around(performance.now())
  if (!p) { note('aim: no face — nothing captured'); return }
  settings.aim = aimAt(p, hudModel(), centreTarget())
  settings.aimFrom = 'aim'
  saveSettings()
  note(`aim set: yaw ${settings.aim.yaw.toFixed(1)}°, pitch ${settings.aim.pitch.toFixed(1)}°`)
  setMode('world')
}

function captureCalib() {
  const p = history.around(performance.now())
  if (!p) {
    note('calib: no face — tap ignored')
    calibMsg = { text: 'no face - hold still, tap again', until: performance.now() + 2500 }
    return
  }
  const point = CALIB_POINTS[calibSamples.length]
  calibSamples.push({ pose: p, hud: glyphCentre(point), target: centreTarget() })
  calibMsg = null
  note(`calib: sample ${calibSamples.length}/${CALIB_POINTS.length}`)
  if (calibSamples.length < CALIB_POINTS.length) return
  const r = solveCalibration(calibSamples, hudModel())
  calibSamples = []
  const verdict = judgeCalibration(r)
  el('calibres').textContent = `${verdict.ok ? '' : 'REJECTED · '}rms ${r.rmsPx.toFixed(1)} px · worst ${Math.max(...r.errors).toFixed(1)} px · fov ${r.hfovDeg.toFixed(1)}°`
  if (!verdict.ok) {
    // Keep the previous aim and FOV, and start over.
    note(`calibration rejected: ${verdict.reason}; aim and FOV unchanged`)
    calibMsg = { text: `rejected: ${verdict.reason}. again`, until: performance.now() + 5000 }
    return
  }
  settings.aim = r.aim
  settings.aimFrom = 'calib'
  settings.hfovDeg = Math.round(r.hfovDeg * 10) / 10
  el<HTMLInputElement>('set-hfovDeg').value = String(settings.hfovDeg)
  saveSettings()
  note(`calibrated: fov ${r.hfovDeg.toFixed(1)}°, aim ${r.aim.yaw.toFixed(1)}/${r.aim.pitch.toFixed(1)}/${r.aim.roll.toFixed(1)}°, rms ${r.rmsPx.toFixed(1)} px`)
  setMode('world')
}

function undoCalib() {
  if (settings.mode !== 'calib' || !calibSamples.length) return
  calibSamples.pop()
  note(`calib: undo → ${calibSamples.length}/${CALIB_POINTS.length}`)
}

/** Where the display's centre ray hits the screen plane, in screen px. */
function headCursor(): { sx: number; sy: number } | null {
  if (!pose) return null
  const m = hudModel()
  const hit = hitScreenPlane(eyePosition(pose, m), displayForward(pose, m))
  return hit ? screenPixel(screenSetup(), hit) : null
}

function dropPin() {
  if (!pose) return
  const m = hudModel()
  const hit = hitScreenPlane(eyePosition(pose, m), displayForward(pose, m))
  if (!hit) { note('pin: not looking toward the screen plane'); return }
  settings.pins.push(hit)
  if (settings.pins.length > 12) settings.pins.shift()
  saveSettings()
  note(`pin ${settings.pins.length} at (${hit[0].toFixed(0)}, ${hit[1].toFixed(0)}) cm`)
}

function clearPins() {
  settings.pins = []
  saveSettings()
  note('pins cleared')
}

const NOTES_W = 260, NOTES_ROWS = 6, INBOX_W = 300, INBOX_ROWS = 4

function panelAction(id: string) {
  if (id === 'clock') { timer.toggle(Date.now()); note(timer.endsAt ? 'focus timer started' : 'focus timer stopped') }
  else if (id === 'notes') {
    const last = notes.pages(NOTES_W, NOTES_ROWS) - 1
    notes.page = notes.page >= last ? 0 : notes.page + 1
  } else if (id === 'inbox') inbox.markRead()
}

function panelScroll(id: string, dir: 1 | -1) {
  if (id === 'notes') notes.turn(dir, NOTES_W, NOTES_ROWS)
  else if (id === 'inbox') inbox.scrollBy(dir)
}

// ── Halo ────────────────────────────────────────────────────────────────────

function restartHalo() {
  haloStarted = true
  halo.feed?.use(settings.haloScript)
  const now = performance.now()
  halo.reset(now)
  refreshLinks()
  halo.splash(now)
  // Setup's nod step needs the webcam gestures.
  halo.nodStep = settings.gestures && !settings.haloRingOnly
  // The demo video starts set up; anything else runs first-run setup once.
  if (!settings.haloOnboarded && settings.haloScript !== 'film') halo.startSetup()
  void fetchHaloItems()
  note(`halo: ${halo.feed?.script.label ?? 'demo'} started`)
}

/** One key (G), or POST /halo/take, starts a filming take: halo mode, the film script, from T0. */
/**
 * K: the HUD frame the glasses show right now, as a 576x288 PNG drawn the way
 * Even Hub's simulator exports one (green, no glow, transparent background).
 * For listing screenshots without the simulator; capture.html (S) also saves
 * the camera scene around it.
 */
function saveHudStill() {
  const c = document.createElement('canvas')
  c.width = SCREEN_W; c.height = SCREEN_H
  drawHudStill(c.getContext('2d')!, lastFrameText, true, sentIcon ?? null)
  c.toBlob(b => {
    if (!b) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(b)
    a.download = stillName(new Date(), `${settings.mode}-hud`)
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    note('saved a HUD still')
  }, 'image/png')
}

function startTake(script = 'film') {
  settings.haloScript = scriptById(script).id
  saveSettings()
  el<HTMLSelectElement>('set-halo-script').value = settings.haloScript
  if (settings.mode !== 'halo') { haloStarted = true; setMode('halo') }
  restartHalo()
}

async function haloSpeech(text: string | null, error?: string) {
  if (grab.hearing) { await grab.speech(text, performance.now(), error); return }
  await halo.speech(text, performance.now(), error)
  const st = halo.current()
  lastAssist = st ? `${st.brief.by}${st.brief.error ? ` (${st.brief.error})` : ''}` : lastAssist
}

/** Which mics the server can transcribe (GET /halo/stt); null until known, and then a hold just tries. */
let voice: { pcm16: boolean; webm: boolean } | null = null
async function checkVoice() {
  try {
    const res = await apiFetch(HALO_STT_PATH)
    if (res.ok) voice = (await res.json()) as typeof voice
  } catch { /* keep the last answer */ }
}
void checkVoice()
setInterval(() => void checkVoice(), 30_000)

// ── Look and grab ───────────────────────────────────────────────────────────
// Hold with no card open while looking at the laptop: the gaze dot goes to the
// Chrome extension (relay role 'pointer'), which outlines the image under it
// and posts it on release; the transcript says where it goes (server/grab.ts).

const postJson = async (path: string, body: unknown) => {
  const res = await apiFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return res.json()
}
let gazeSeq = 0
let lastGazeAt = 0
const grabDo: GrabDo = (id, cancel) => postJson('/halo/grab/do', { id, cancel })
const grab = new Grab(
  async said => {
    note(`grab: heard "${said}"`)
    const r = (await postJson('/halo/grab/plan', { said, seq: gazeSeq })) as GrabCard | { error: string }
    note('error' in r ? `grab: ${r.error}` : `grab: ${r.what} → ${r.where}`)
    return r
  },
  async (id, cancel) => {
    const r = await grabDo(id, cancel)
    if (!cancel) note('error' in r ? `grab failed: ${r.error}` : `grab: ${r.line}`)
    return r
  },
)

/** A hold can point when Halo shows no card or setup and the webcam sees him. */
function canPoint() {
  return settings.mode === 'halo' && !halo.open && !halo.inSetup && !settings.haloRingOnly && !!pose && grab.state === 'idle'
}

/** Where his line of sight meets the laptop screen, as fractions of the screen, or null when it misses. */
function gazeOnScreen(): { u: number; v: number } | null {
  if (!pose) return null
  const ray = hudRay(pose, hudModel(), halo.sight.x, halo.sight.y)
  const hit = hitScreenPlane(ray.origin, ray.dir)
  if (!hit) return null
  const s = screenSetup()
  const p = screenPixel(s, hit)
  return { u: p.sx / s.pxW, v: p.sy / s.pxH }
}

/** While pointing, about 30 times a second; nothing otherwise. */
function sendGaze(now: number) {
  if (!grab.pointing || now - lastGazeAt < 33) return
  const g = gazeOnScreen()
  if (!g) return
  lastGazeAt = now
  link.send({ t: 'gaze', u: g.u, v: g.v, holding: true, seq: gazeSeq })
}

function haloPoint(on: boolean, laptop = false) {
  const now = performance.now()
  if (on) {
    if (!grab.start(now)) return
    gazeSeq++
    const via = laptop || link.peers.glasses === 0 ? 'laptop' : 'glasses'
    micVia = via
    if (via === 'glasses') link.send({ t: 'mic', on: true })
    else void laptopMic.start()
    note(`grab: pointing (${via} mic)${(link.peers.pointer ?? 0) ? '' : ', no browser extension connected'}`)
  } else {
    const g = gazeOnScreen()
    link.send({ t: 'gaze', u: g?.u ?? -1, v: g?.v ?? -1, holding: false, seq: gazeSeq })
    grab.release(now)
    closeMic()
  }
}

/** Which mic is open for the current hold, if any. */
let micVia: 'glasses' | 'laptop' | null = null

/**
 * Hold to talk. `laptop` forces the laptop mic (the T key); a glasses hold uses
 * the glasses mic when the phone is connected, and the laptop mic otherwise.
 */
function haloTalk(on: boolean, laptop = false) {
  const now = performance.now()
  if (on) {
    const via = laptop || link.peers.glasses === 0 ? 'laptop' : 'glasses'
    void checkVoice()
    // No speech service for this mic: say "voice off" now instead of recording for nothing.
    if (halo.canTalk && voice && !voice[via === 'laptop' ? 'webm' : 'pcm16']) {
      halo.voiceOff(now)
      note(`halo: voice off (${via === 'laptop' ? 'laptop mic needs OPENAI_API_KEY' : 'no HALO_STT_URL or OPENAI_API_KEY'})`)
      return
    }
    if (!halo.talkStart(now)) return
    micVia = via
    if (micVia === 'glasses') link.send({ t: 'mic', on: true })
    else void laptopMic.start()
    note(`halo: talking (${micVia} mic)`)
  } else {
    halo.talkEnd()
    closeMic()
  }
}

function closeMic() {
  if (micVia === 'laptop') laptopMic.stop()
  else if (micVia === 'glasses') link.send({ t: 'mic', on: false })
  micVia = null
}

/** Laptop microphone stand-in for the glasses mic (hold T in halo mode). */
const laptopMic = {
  rec: null as MediaRecorder | null,
  chunks: [] as Blob[],
  get active() { return this.rec?.state === 'recording' },
  async start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!halo.isTalking && !grab.pointing) { stream.getTracks().forEach(t => t.stop()); void haloSpeech(null, 'too short'); return }
      this.chunks = []
      this.rec = new MediaRecorder(stream)
      this.rec.ondataavailable = e => { if (e.data.size) this.chunks.push(e.data) }
      this.rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop())
        void uploadSpeech(new Blob(this.chunks, { type: this.rec?.mimeType || 'audio/webm' }))
      }
      this.rec.start()
      micState = 'listening (laptop)'
    } catch (e) {
      micState = 'laptop mic failed'
      note(`laptop mic failed: ${e}`)
      halo.talkEnd()
      void haloSpeech(null, 'mic failed')
    }
  },
  stop() { if (this.active) this.rec!.stop(); micState = 'closed (laptop)' },
}

async function uploadSpeech(blob: Blob) {
  try {
    const res = await apiFetch(`${HALO_STT_PATH}?format=webm`, { method: 'POST', body: blob })
    const j = (await res.json()) as { text?: string; error?: string; offline?: boolean }
    const err = j.offline ? 'no OPENAI_API_KEY' : j.error
    note(j.text ? `heard: ${j.text}` : `speech failed: ${err}`)
    await haloSpeech(j.text ?? null, err)
  } catch (e) {
    await haloSpeech(null, String(e))
  }
}

/** Head nod and shake, fed every frame while a halo card (or a grab card) is open. */
function feedGestures(now: number) {
  measureNod(now)
  if (settings.mode === 'halo' && settings.gestures && pose && grab.deciding) {
    const e = eulerFromRotation(pose.R)
    const r = rawPose ? eulerFromRotation(rawPose.R) : undefined
    const g = gestures.push(now, e.yaw, e.pitch, r)
    if (g && grab.gesture(g, now)) note(`grab: ${g}`)
    return
  }
  if (settings.mode !== 'halo' || !settings.gestures || !pose || !halo.current()) { gestures.reset(); return }
  const e = eulerFromRotation(pose.R)
  const r = rawPose ? eulerFromRotation(rawPose.R) : undefined
  const g = gestures.push(now, e.yaw, e.pitch, r)
  if (g && halo.gesture(g, now)) note(`halo: ${g}`)
}

/** Halo setup's nod step: measure one nod from the raw pose and tune the detector to it. */
function measureNod(now: number) {
  if (settings.mode !== 'halo' || !halo.wantsNod || !rawPose) { nodMeasure.reset(); return }
  const e = eulerFromRotation(rawPose.R)
  const m = nodMeasure.push(now, -e.pitch, e.yaw)
  if (!m) return
  settings.nodTune = tuneFromNod(m)
  gestures.setNod(nodConfig(settings.nodTune))
  saveSettings()
  const t = settings.nodTune
  note(`halo setup: nod ${m.depth.toFixed(1)}° in ${Math.round(m.ms)} ms (peak ${Math.round(m.vel)}°/s); a nod now needs ${t.minDeg.toFixed(1)}°, ${Math.round(t.minVel)}°/s, back within ${Math.round(t.maxMs)} ms`)
  halo.nodMeasured('got your nod', now)
}

/** Ask the glasses for IMU samples while halo has no head tracking; stop a while after tracking is back. */
function wantImu(now: number) {
  const tracked = !settings.haloRingOnly && !!pose
  if (tracked) { noPoseSince = null; poseSince ??= now } else { poseSince = null; noPoseSince ??= now }
  const want = settings.mode === 'halo' && settings.haloImu && link.peers.glasses > 0
    && (imuAsked ? !(poseSince !== null && now - poseSince > IMU_OFF_AFTER_MS) : noPoseSince !== null && now - noPoseSince > IMU_AFTER_MS)
  if (want === imuAsked) return
  imuAsked = want
  imuGestures.reset()
  link.send({ t: 'imu', on: want, pace: IMU_PACE })
  if (!want) imuState = 'off'
}

/** True while onInput runs for a laptop key, so hold-to-talk uses the laptop mic. */
let kindFromKeyboard = false

/** Glasses input (and Space as a tap). The rules live in routing.ts. */
function onInput(kind: GlassesInput, source: InputSource = 'unknown') {
  if (kind === 'double') note('glasses: double-tap (exit)')
  const a = route(kind, source, {
    mode: settings.mode,
    focused: settings.mode === 'panels' ? focus.focused : null,
    calibSamples: calibSamples.length,
    halo: {
      open: halo.open !== null, canTalk: halo.canTalk, talking: halo.isTalking, setup: halo.inSetup, away: halo.away,
      canPoint: canPoint(), pointing: grab.pointing, grab: grab.deciding,
      arranging: halo.arranging, dragging: halo.dragging,
    },
  })
  switch (a.do) {
    case 'none': return
    case 'toggleStatus': return setBool('status', !settings.status)
    case 'captureAim': return captureAim()
    case 'captureCalib': return captureCalib()
    case 'undoCalib': return undoCalib()
    case 'panelAction': return panelAction(a.id)
    case 'dropPin': return dropPin()
    case 'centreMap': return centreMapOnGaze()
    case 'setMode': return setMode(a.mode)
    case 'cycleMode': return cycleMode(a.dir)
    case 'panelScroll': return panelScroll(a.id, a.dir)
    case 'scrollDoc': return scrollDoc(a.dir)
    case 'zoomMap': return zoomMap(a.dz)
    case 'haloTap': { halo.tap(performance.now()); return }
    case 'haloClose': { if (halo.closeCard(performance.now())) note('halo: card closed (double-tap)'); return }
    case 'haloMove': { halo.move(a.dir); return }
    case 'haloTalk': return haloTalk(a.on, source === 'unknown' && kindFromKeyboard)
    case 'haloSkipSetup': { halo.skipSetup(performance.now()); return }
    case 'haloPoint': return haloPoint(a.on, source === 'unknown' && kindFromKeyboard)
    case 'grabTap': { grab.tap(performance.now()); return }
    case 'haloDrag': { a.on ? halo.dragStart(performance.now()) : halo.dragEnd(); return }
    case 'haloArrangeDone': { halo.endArrange(performance.now()); return }
    case 'haloDragCancel': { halo.dragCancel(performance.now()); return }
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

/** Constant-velocity lead on yaw and pitch (the fast channels). */
function predict(p: Pose, tSec: number): Pose {
  const lead = settings.leadMs / 1000
  const e = eulerFromRotation(p.R)
  const yaw = predictors.yaw.predict(e.yaw, tSec, lead)
  const pitch = predictors.pitch.predict(e.pitch, tSec, lead)
  if (lead <= 0) return p
  return { R: rotationFromEuler({ yaw, pitch, roll: e.roll }), t: p.t }
}

/**
 * Simulated head: sits 55 cm in front of the screen centre and looks at the
 * mouse. The mouse cannot leave the screen, so the outer 15% on each side
 * ramps out to twice the distance: push the mouse to an edge to look past
 * the bezel at the panels.
 */
function simulatedPose(): Pose | null {
  const s = screenSetup()
  const t: Vec3 = [0, screenPoint(s, s.pxW / 2, s.pxH / 2)[1], 55]
  // Preview: the mouse is on the room view, and the sight point (where Halo's
  // open box is) goes exactly there, so the icons above the laptop are reachable.
  if (PREVIEW) {
    if (!mouseRoom) return null
    const at = settings.mode === 'halo' ? sightPoint(hudModel(), settings.haloSight) : { x: SCREEN_W / 2, y: SCREEN_H / 2 }
    return poseLookingAt(mouseRoom, t, hudModel(), at.x, at.y)
  }
  if (!mouseScreen) return null
  const stretch = (v: number, size: number) => {
    const u = (v - size / 2) / (size / 2)
    const a = Math.abs(u)
    const k = a < 0.7 ? a : 0.7 + (a - 0.7) * (1.3 / 0.3)
    return size / 2 + Math.sign(u) * k * (size / 2)
  }
  const target = screenPoint(s, stretch(mouseScreen.sx, s.pxW), stretch(mouseScreen.sy, s.pxH))
  const { yaw, pitch } = yawPitchFromDir(normalize(sub(target, t)))
  // Undo the aim offset so the head cursor lands exactly on the mouse.
  return { R: rotationFromEuler({ yaw: yaw - settings.aim.yaw, pitch: pitch - settings.aim.pitch, roll: 0 }), t }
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
    if (PREVIEW && !settings.sim) { setBool('sim', true); note('preview: no camera, the mouse is your head') }
  }
}

let cameraStarted = false
/** The webcam and the face model, once. Preview starts without them (no prompt, no 13 MB download) until asked. */
function wantCamera() {
  if (cameraStarted) return
  cameraStarted = true
  note('starting camera + face landmarker…')
  void startCamera()
  void startFace()
}

// ── Hand gestures (webcam) ─────────────────────────────────────────────────

let hands: HandTracker | null = null
let handsLoading = false
let handsAt = -Infinity
let handState = 'off'
/** What the hand model saw last (describeHands), for the side panel while tuning. */
let handSeen = ''
const handGestures = new HandGestures()
/** The hand model runs at most this often (it shares the GPU with the face model). */
const HAND_EVERY_MS = 60

/** Hand gestures only while there is something to answer or move through: an open card, the away list, a grab card, or "sending...". */
function wantHands(): boolean {
  return settings.mode === 'halo' && settings.haloHands && !settings.sim && !halo.inSetup && !halo.isTalking
    && (halo.open !== null || halo.away || halo.waiting || grab.deciding)
}

/** On a new camera frame: load the hand model the first time it's wanted, then read the hands and act. */
function trackHands(src: HTMLVideoElement | VideoFrame, now: number) {
  if (!wantHands()) { handGestures.reset(); return }
  if (!hands) {
    if (handsLoading) return
    handsLoading = true
    handState = 'loading'
    note('loading the hand gesture model…')
    void HandTracker.create()
      .then(h => { hands = h; handState = `ready (${h.delegate})`; note(`hand gestures ready (${h.delegate})`) })
      .catch(e => { handState = `failed: ${e}`; note(`hand gesture model failed: ${e}`) })
    return
  }
  if (now - handsAt < HAND_EVERY_MS) return
  handsAt = now
  let seen
  try { seen = hands.detect(src, now).hands } catch (e) { handState = `error: ${e}`; return }
  handSeen = describeHands(seen)
  const g = handGestures.push(now, seen)
  if (g) onHandGesture(g, now)
}

/** A thumbs-up (the only hand gesture since Nov 28): yes on a grab card or a Halo card. */
function onHandGesture(g: HandGesture, now: number) {
  if (grab.deciding) {
    if (grab.gesture('nod', now)) note('grab: thumbs-up (webcam)')
    return
  }
  if (halo.handGesture(g, now)) note('halo: thumbs-up (webcam)')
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

/**
 * Drop the pose once no face has been seen for FACE_TIMEOUT_MS. Checked on
 * every animation frame, not only on new camera frames. Otherwise a stalled
 * webcam, a model that never loaded, or switching sim off would freeze the
 * last pose on the HUD and still report "tracking".
 */
const FACE_TIMEOUT_MS = 300
function expirePose(now: number) {
  if (now - lastFaceAt <= FACE_TIMEOUT_MS || (!pose && !rawPose)) return
  pose = rawPose = null
  landmarks = null
  filters.reset()
  predictors.yaw.reset(); predictors.pitch.reset()
  // Calibration taps must not reach back to a pose from before the loss.
  history.clear()
}

/** `bgFrame`: a camera frame from the hidden-page pump (runHidden), used instead of the <video>. */
function track(now: number, bgFrame?: VideoFrame) {
  if (settings.sim) {
    const p = simulatedPose()
    rawPose = pose = p
    if (p) { history.push(now, p); lastFaceAt = now }
    return
  }
  expirePose(now)
  if (!face) return
  if (!bgFrame) {
    if (video.readyState < 2) return
    if (HAS_RVFC) {
      if (!newVideoFrame) return
      newVideoFrame = false
    } else {
      if (video.currentTime === lastVideoTime) return
      lastVideoTime = video.currentTime
    }
  }
  const r = face.detect(bgFrame ?? video, now)
  inferMs = ema(inferMs, r.inferMs)
  trackHands(bgFrame ?? video, now)
  camStamps.push(now)
  while (camStamps.length && now - camStamps[0] > 2000) camStamps.shift()
  landmarks = r.landmarks
  if (r.matrix) {
    rawPose = poseFromMediaPipe(r.matrix, settings.depthScale)
    const filtered = smooth(rawPose, now / 1000)
    history.push(now, filtered)
    pose = predict(filtered, now / 1000)
    lastFaceAt = now
  }
}

// ── Screen ↔ page ───────────────────────────────────────────────────────────

/** Screen px → page px. Exact in fullscreen; approximate (browser chrome) otherwise. */
function screenToClient(sx: number, sy: number) {
  if (document.fullscreenElement) return { x: sx, y: sy }
  const side = (window.outerWidth - window.innerWidth) / 2
  const top = window.outerHeight - window.innerHeight - side
  return { x: sx - window.screenX - side, y: sy - window.screenY - top }
}

function clientToScreen(x: number, y: number) {
  const o = screenToClient(0, 0)
  return { sx: x - o.x, sy: y - o.y }
}

const clientToWorld = (x: number, y: number): Vec3 => {
  const s = clientToScreen(x, y)
  return screenPoint(screenSetup(), s.sx, s.sy)
}

const worldToClient = (p: Vec3) => {
  const px = screenPixel(screenSetup(), p)
  return screenToClient(px.sx, px.sy)
}

// ── Stage: what the laptop screen shows in map / doc mode ───────────────────

const stage = el('stage')
const mapCanvas = el<HTMLCanvasElement>('mapcanvas')
const mctx = mapCanvas.getContext('2d')!
const doc = el('doc')
const docBody = el('docbody')
let land: ReturnType<typeof loadLand> | null = null

/** Right edge of the visible stage: the side panel covers the rest. */
const stageRight = () => (document.body.classList.contains('panel-hidden') || PREVIEW ? innerWidth : el('panel').getBoundingClientRect().left)
const mapStage = () => ({ cx: stageRight() / 2, cy: innerHeight / 2 })

function showStage() {
  stage.dataset.scene = settings.mode === 'map' || settings.mode === 'doc' ? settings.mode : ''
  // Without a scene on the laptop screen, the panel takes the whole page (tracker.css, body.dash).
  document.body.classList.toggle('dash', !stage.dataset.scene && !PREVIEW)
  if (settings.mode === 'map' && !land) land = loadLand()
}

function zoomMap(dz: number) {
  const c = gazeClient ?? { x: mapStage().cx, y: mapStage().cy }
  settings.map = zoomAt(settings.map, mapStage(), c.x, c.y, dz)
  saveSettings()
}

function centreMapOnGaze() {
  if (!gazeClient) return
  const s = mapStage()
  settings.map = panBy(settings.map, s.cx - gazeClient.x, s.cy - gazeClient.y)
  saveSettings()
}

function bindMap() {
  let drag: { x: number; y: number } | null = null
  mapCanvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; mapCanvas.setPointerCapture(e.pointerId) })
  mapCanvas.addEventListener('pointermove', e => {
    if (!drag) return
    settings.map = panBy(settings.map, e.clientX - drag.x, e.clientY - drag.y)
    drag = { x: e.clientX, y: e.clientY }
  })
  mapCanvas.addEventListener('pointerup', () => { drag = null; saveSettings() })
  mapCanvas.addEventListener('wheel', e => {
    e.preventDefault()
    settings.map = zoomAt(settings.map, mapStage(), e.clientX, e.clientY, -Math.sign(e.deltaY) * 0.25)
    saveSettings()
  }, { passive: false })
}

function drawStage() {
  if (settings.mode !== 'map' || !land) return
  const dpr = window.devicePixelRatio || 1
  const w = innerWidth, h = innerHeight
  if (mapCanvas.width !== w * dpr || mapCanvas.height !== h * dpr) { mapCanvas.width = w * dpr; mapCanvas.height = h * dpr }
  mctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  drawMap(mctx, land, settings.map, mapStage(), w, h, gazeCity)
  const g = fromClient(settings.map, mapStage(), mapStage().cx, mapStage().cy)
  el('mapinfo').textContent = `${g.lat.toFixed(1)}°, ${g.lon.toFixed(1)}° · zoom ${settings.map.zoom.toFixed(2)}`
}

// Doc: README + PLAN, so the demo document is the project's own write-up.
function renderDoc() {
  docBody.innerHTML = markdownToHtml(`${readmeMd}\n\n${planMd}`)
}

function scrollDoc(dir: 1 | -1) {
  doc.scrollBy({ top: dir * doc.clientHeight * 0.6, behavior: 'smooth' })
}

function docGeom(): DocGeom {
  const base = docBody.getBoundingClientRect().top - doc.getBoundingClientRect().top + doc.scrollTop
  const headings = [...docBody.querySelectorAll('h1, h2')].map(h => ({
    text: h.textContent ?? '',
    y: (h as HTMLElement).getBoundingClientRect().top - doc.getBoundingClientRect().top + doc.scrollTop - base,
  }))
  return { scrollTop: doc.scrollTop, clientHeight: doc.clientHeight, scrollHeight: docBody.scrollHeight, headings }
}

/** The glossary note for the block under the head cursor. */
function docNote(): { lines: string[]; anchor: Vec3; side: 'left' | 'right' } | null {
  if (!gazeClient) return null
  const hitEl = document.elementFromPoint(gazeClient.x, gazeClient.y)
  const block = hitEl?.closest('#docbody p, #docbody li, #docbody h1, #docbody h2, #docbody h3, #docbody pre')
  for (const b of docBody.querySelectorAll('.gazed')) if (b !== block) b.classList.remove('gazed')
  if (!block) return null
  block.classList.add('gazed')
  const terms = termsIn(block.textContent ?? '')
  if (!terms.length) return null
  const col = docBody.getBoundingClientRect()
  const r = block.getBoundingClientRect()
  const side = gazeClient.x < (col.left + col.right) / 2 ? 'left' : 'right'
  const x = side === 'left' ? col.left - 12 : col.right + 12
  return { lines: noteLines(terms, 210, 5), anchor: clientToWorld(x, Math.max(r.top, 0) + 10), side }
}

// ── World layers ────────────────────────────────────────────────────────────

function buildPanels(): Panel[] {
  const s = screenSetup()
  const tl = screenPoint(s, 0, 0), br = screenPoint(s, s.pxW, s.pxH)
  const h = tl[1] - br[1], g = settings.panelGapCm
  const now = Date.now()
  return [
    { id: 'clock', anchor: [tl[0] - g, tl[1] - h * 0.25, 0], content: clockContent(now, timer) },
    {
      id: 'notes', anchor: [br[0] + g, tl[1] - h * 0.1, 0], content: notes.content(NOTES_W, NOTES_ROWS),
      scroll: { first: notes.page * NOTES_ROWS, visible: NOTES_ROWS, total: notes.lines(NOTES_W).length },
    },
    {
      id: 'inbox', anchor: [0, tl[1] + g * 0.6, 0], content: inbox.content(now, INBOX_W, INBOX_ROWS),
      scroll: { first: inbox.scroll, visible: INBOX_ROWS, total: inbox.messages.length },
    },
  ]
}

/** Client-px bounding box of what the HUD can see on the screen plane. */
function hudWindow(): { x0: number; y0: number; x1: number; y1: number } | null {
  if (!pose) return null
  const pts = hudFootprint(pose, hudModel(), ROWS * LINE_H)
  if (pts.some(p => !p)) {
    const r = stageRight()
    return { x0: -1500, y0: -1500, x1: r + 1500, y1: innerHeight + 1500 }
  }
  const c = pts.map(p => worldToClient(p!))
  return {
    x0: Math.min(...c.map(p => p.x)), y0: Math.min(...c.map(p => p.y)),
    x1: Math.max(...c.map(p => p.x)), y1: Math.max(...c.map(p => p.y)),
  }
}

function updateLayer() {
  layer = []
  gazeCity = null
  const cur = headCursor()
  gazeClient = cur ? screenToClient(cur.sx, cur.sy) : null
  if (settings.mode !== 'doc') for (const b of docBody.querySelectorAll('.gazed')) b.classList.remove('gazed')
  const hud = hudModel()
  const s = screenSetup()
  if (settings.mode === 'halo') {
    // Halo also draws without a face: the away list.
    halo.layout(s, settings.panelGapCm)
    halo.focusMode = settings.haloFocus
    halo.cornerIcon = settings.haloCornerIcon
    const now = performance.now()
    wantImu(now)
    halo.imuGestures = imuAsked && now - imuLastAt < 1500
    halo.hitDeg = settings.haloBoxDeg > 0 ? settings.haloBoxDeg : HIT_DEG
    halo.focus.dwellMs = settings.haloHoldMs >= 0 ? settings.haloHoldMs : DWELL_MS
    halo.handoffMs = settings.haloHandoffMs >= 0 ? settings.haloHandoffMs : HANDOFF_MS
    halo.sight = sightPoint(hud, settings.haloSight)
    layer = halo.frame(settings.haloRingOnly ? null : pose, hud, now)
    grab.extension = (link.peers.pointer ?? 0) > 0
    haloIcon = halo.iconSlot
    if (grab.active(now)) { layer = grab.frame(now); haloIcon = null }
    return
  }
  haloIcon = null
  if (!pose) return

  if (settings.mode === 'panels') {
    panels = buildPanels()
    const f = spaceFrame(pose, hud, panels, settings.pins, focus, performance.now())
    layer = f.items
    if (f.focused === 'inbox' && focus.heldFor(performance.now()) > 1500) inbox.markRead()
  } else if (settings.mode === 'map' && land) {
    // Coastline dots ~11 HUD px apart: convert to client px at the current distance.
    const hudPerClient = (focalPx(hud) * (s.widthCm / s.pxW)) / Math.max(20, pose.t[2])
    const r = mapHudItems({
      pose, hud, land, view: settings.map, stage: mapStage(), clientToWorld,
      onScreen: { x0: 0, y0: 0, x1: stageRight(), y1: innerHeight },
      window: hudWindow(), stepPx: 11 / hudPerClient, gaze: gazeClient, now: Date.now(),
    })
    layer = r.items
    gazeCity = r.gazeCity
  } else if (settings.mode === 'doc') {
    const tl = screenPoint(s, 0, 0), br = screenPoint(s, s.pxW, s.pxH)
    const col = docBody.getBoundingClientRect()
    const vp = doc.getBoundingClientRect()
    const cx = (col.left + col.right) / 2
    layer = docHudItems({
      pose, hud, geom: docGeom(),
      barTop: [br[0] + 2.5, tl[1], 0], barBottom: [br[0] + 2.5, br[1], 0],
      columnTop: clientToWorld(cx, vp.top), columnBottom: clientToWorld(cx, vp.bottom),
      note: docNote(),
    })
  }
}

// ── Frames to the glasses ───────────────────────────────────────────────────

function statusText(): string {
  if (!settings.status) return ''
  const fps = stats.glassesFps ? `${stats.glassesFps.toFixed(1)}fps` : '-fps'
  return `${settings.mode}  ${fps}  push ${stats.pushMs.toFixed(0)}ms  ${pose ? '' : 'NO FACE'}`
}

function sendFrame(now: number) {
  const idx = calibSamples.length
  lastFrameText = composeFrame(frameItems({
    mode: settings.mode,
    clock: Math.floor(now / 100),
    pose,
    hud: hudModel(),
    screen: screenSetup(),
    outsetCm: settings.outsetCm,
    outline: settings.outline,
    status: statusText(),
    layer,
    calib: idx < CALIB_POINTS.length
      ? {
          point: CALIB_POINTS[idx], index: idx, total: CALIB_POINTS.length,
          message: calibMsg && now < calibMsg.until ? calibMsg.text : undefined,
        }
      : undefined,
  }))
  // The corner icon goes with the frame that leaves room for it.
  if (haloIcon !== sentIcon && link.send({ t: 'icon', slot: haloIcon })) sentIcon = haloIcon
  const cardOpen = settings.mode === 'halo' && halo.open !== null
  if (cardOpen !== sentCard && link.send({ t: 'card', open: cardOpen })) sentCard = cardOpen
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
const wallCanvas = el<HTMLCanvasElement>('wall')
const wctx = wallCanvas.getContext('2d')!

/**
 * The aim / calibration target: a tall vertical line with a short tick. The HUD
 * is focused much further away than the laptop, so with both eyes open its
 * diamond shows twice, side by side (about ±2.4° at 55 cm). A long vertical
 * line is easy to centre between two dots; the tick sets the height, which the
 * doubling doesn't affect.
 */
function drawTarget(cx: number, cy: number, label: string) {
  const reach = Math.min(innerHeight * 0.42, 360)
  octx.strokeStyle = '#fbbf24'
  octx.lineWidth = 2
  octx.beginPath()
  octx.moveTo(cx, cy - reach); octx.lineTo(cx, cy + reach)
  octx.moveTo(cx - 28, cy); octx.lineTo(cx + 28, cy)
  octx.stroke()
  octx.beginPath(); octx.arc(cx, cy, 4, 0, Math.PI * 2); octx.stroke()
  if (label) {
    octx.fillStyle = '#fbbf24'
    octx.font = '14px ui-monospace, Consolas, monospace'
    octx.fillText(label, cx + 14, cy + 44)
    octx.fillText('both eyes open: this line midway between the two ◆', cx + 14, cy + 64)
  }
}

function drawOverlay() {
  const dpr = window.devicePixelRatio || 1
  if (overlay.width !== innerWidth * dpr || overlay.height !== innerHeight * dpr) {
    overlay.width = innerWidth * dpr
    overlay.height = innerHeight * dpr
  }
  octx.setTransform(dpr, 0, 0, dpr, 0, 0)
  octx.clearRect(0, 0, innerWidth, innerHeight)
  if (PREVIEW) return // the room view draws the gaze and footprint instead
  const s = screenSetup()

  if (settings.mode === 'aim' || settings.mode === 'calib') {
    const c = screenToClient(s.pxW / 2, s.pxH / 2)
    const label = settings.mode === 'calib' ? `calibration ${Math.min(calibSamples.length + 1, CALIB_POINTS.length)}/${CALIB_POINTS.length}` : 'aim'
    drawTarget(c.x, c.y, label)
  }

  if (!pose) return
  const m = hudModel()

  // What the glasses can see, outlined on the screen (looks good on video). Over
  // the dashboard it would cross every card, and the wall map shows it there,
  // so then only with the panel hidden (H).
  const covered = document.body.classList.contains('dash') && !document.body.classList.contains('panel-hidden')
  if (settings.footprint && !covered) {
    const pts = hudFootprint(pose, m, ROWS * LINE_H)
    if (pts.every(Boolean)) {
      octx.strokeStyle = 'rgba(74, 222, 128, 0.55)'
      octx.lineWidth = 1.5
      octx.setLineDash([6, 5])
      octx.beginPath()
      pts.forEach((p, i) => { const c = worldToClient(p!); i ? octx.lineTo(c.x, c.y) : octx.moveTo(c.x, c.y) })
      octx.closePath()
      octx.stroke()
      octx.setLineDash([])
    }
  }

  if (!gazeClient) return
  const c = gazeClient
  octx.strokeStyle = '#38bdf8'
  octx.lineWidth = 3
  octx.beginPath(); octx.arc(c.x, c.y, 14, 0, Math.PI * 2); octx.stroke()
  octx.fillStyle = '#38bdf8'
  octx.beginPath(); octx.arc(c.x, c.y, 3, 0, Math.PI * 2); octx.fill()
}

/**
 * Draw a w × h canvas at the size it is shown (× devicePixelRatio, up to 4×),
 * so the big HUD on the dashboard stays sharp; callers keep drawing in w × h.
 */
function fitCanvas(c: HTMLCanvasElement, ctx: CanvasRenderingContext2D, w: number, h: number) {
  const k = Math.min(4, Math.max(1, (c.clientWidth * (window.devicePixelRatio || 1)) / w))
  const cw = Math.round(w * k), ch = Math.round(h * k)
  if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch }
  ctx.setTransform(cw / w, 0, 0, ch / h, 0, 0)
}

/** The frame as the glasses lay it out, over a ghost of the monitor for world-lock checks. */
function drawHudPreview() {
  fitCanvas(hudCanvas, hctx, SCREEN_W, SCREEN_H)
  hctx.fillStyle = '#000'
  hctx.fillRect(0, 0, SCREEN_W, SCREEN_H)
  hctx.strokeStyle = '#13261a'
  hctx.lineWidth = 1
  for (let r = 1; r < ROWS; r++) {
    hctx.beginPath(); hctx.moveTo(0, r * LINE_H + 0.5); hctx.lineTo(SCREEN_W, r * LINE_H + 0.5); hctx.stroke()
  }
  if (pose) {
    // Ghost monitor: where the real screen sits behind the HUD (not sent to the glasses).
    const s = screenSetup(), m = hudModel()
    const corners = [screenPoint(s, 0, 0), screenPoint(s, s.pxW, 0), screenPoint(s, s.pxW, s.pxH), screenPoint(s, 0, s.pxH)]
    const pts = corners.map(p => projectToHud(pose!, m, p))
    if (pts.every(Boolean)) {
      hctx.strokeStyle = '#1e3a5f'
      hctx.lineWidth = 2
      hctx.beginPath()
      pts.forEach((p, i) => (i ? hctx.lineTo(p!.x, p!.y) : hctx.moveTo(p!.x, p!.y)))
      hctx.closePath()
      hctx.stroke()
    }
    hctx.strokeStyle = '#334155'
    hctx.beginPath()
    hctx.moveTo(SCREEN_W / 2 - 8, SCREEN_H / 2); hctx.lineTo(SCREEN_W / 2 + 8, SCREEN_H / 2)
    hctx.moveTo(SCREEN_W / 2, SCREEN_H / 2 - 8); hctx.lineTo(SCREEN_W / 2, SCREEN_H / 2 + 8)
    hctx.stroke()
  }
  hctx.fillStyle = '#4ade80'
  hctx.font = '20px "Segoe UI Symbol", "Segoe UI", system-ui, sans-serif'
  hctx.textBaseline = 'middle'
  for (const g of layoutFrame(lastFrameText)) hctx.fillText(g.ch, g.x, g.y + LINE_H / 2)
  if (sentIcon) drawIcon(hctx, sentIcon, ICON_BOX.x, ICON_BOX.y)
}

// ── Preview room ────────────────────────────────────────────────────────────

const roomCanvas = el<HTMLCanvasElement>('room')
const rctx = roomCanvas.getContext('2d')!
let room: { view: ReturnType<typeof roomView>; key: string } | null = null

/**
 * Preview: a front-on map of the room around the laptop above the HUD window.
 * The mouse points at a spot in it (see simulatedPose); the screen sits low
 * with headroom above the top row of icons. Layout and scale in previewRoom.ts.
 */
function drawRoom() {
  const banner = el('preview-banner').getBoundingClientRect().bottom
  const { room: r, hud } = previewLayout(innerWidth, innerHeight, banner)
  const s = screenSetup()
  const tl = screenPoint(s, 0, 0), br = screenPoint(s, s.pxW, s.pxH)
  const views = settings.mode === 'halo' ? halo.views() : []
  // Held still while an icon is dragged, or the room would rescale under the mouse.
  const view = room && halo.dragging ? room.view : roomView(roomBounds(tl, br, views.map(v => v.anchor)), r)
  const key = [innerWidth, innerHeight, banner].join()
  if (!room || room.key !== key) {
    const hs = el('hud').style
    hs.left = `${hud.x}px`; hs.top = `${hud.y}px`; hs.width = `${hud.w}px`; hs.height = `${hud.h}px`
    const cs = roomCanvas.style
    cs.left = `${r.x}px`; cs.top = `${r.y}px`; cs.width = `${r.w}px`; cs.height = `${r.h}px`
    roomCanvas.hidden = false
  }
  room = { view, key }
  // For scripts/smoke.mjs: where an icon is on the page, and what is open.
  ;(window as unknown as { haloPreview?: object }).haloPreview ??= {
    at: (id: string) => room?.view.toClient(halo.anchor(id)),
    focused: () => halo.focus.focused,
  }
  const dpr = window.devicePixelRatio || 1
  if (roomCanvas.width !== Math.round(r.w * dpr) || roomCanvas.height !== Math.round(r.h * dpr)) {
    roomCanvas.width = Math.round(r.w * dpr)
    roomCanvas.height = Math.round(r.h * dpr)
  }
  const c = rctx
  c.setTransform(dpr, 0, 0, dpr, -r.x * dpr, -r.y * dpr) // draw in client px
  c.clearRect(r.x, r.y, r.w, r.h)
  const P = (p: Vec3) => view.toClient(p)

  // The laptop: lit screen, a thin base under it.
  const a = P(tl), b = P(br)
  c.fillStyle = '#0f1d2b'
  c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
  c.strokeStyle = '#38bdf8'
  c.lineWidth = 1.5
  c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
  const baseH = Math.max(4, (b.y - a.y) * 0.06)
  c.fillStyle = '#1b2733'
  c.fillRect(a.x - (b.x - a.x) * 0.06, b.y + 3, (b.x - a.x) * 1.12, baseH)
  c.font = '13px ui-monospace, Consolas, monospace'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = '#334155'
  c.fillText('laptop', (a.x + b.x) / 2, (a.y + b.y) / 2)

  // The icons where they hang in the room.
  c.font = `${Math.round(Math.max(13, Math.min(18, view.k * 0.9)))}px ui-monospace, Consolas, monospace`
  for (const v of views) {
    const q = P(v.anchor)
    c.fillStyle = v.def.id === halo.focus.focused ? '#4ade80' : v.unseen ? '#fbbf24' : v.pending ? '#e2e8f0' : '#64748b'
    c.fillText(v.pending ? `● ${v.def.label} (${v.pending})` : `· ${v.def.label}`, q.x, q.y)
  }

  if (pose) {
    const m = hudModel()
    // What the glasses cover right now.
    const pts = hudFootprint(pose, m, ROWS * LINE_H)
    if (pts.every(Boolean)) {
      c.strokeStyle = 'rgba(74, 222, 128, 0.6)'
      c.fillStyle = 'rgba(74, 222, 128, 0.05)'
      c.lineWidth = 1.5
      c.setLineDash([6, 5])
      c.beginPath()
      pts.forEach((p, i) => { const q = P(p!); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y) })
      c.closePath()
      c.fill()
      c.stroke()
      c.setLineDash([])
    }
    // Where the open box is (the sight point), on the screen plane.
    const at = settings.mode === 'halo' ? halo.sight : { x: SCREEN_W / 2, y: SCREEN_H / 2 }
    const ray = hudRay(pose, m, at.x, at.y)
    const hit = hitScreenPlane(ray.origin, ray.dir)
    if (hit) {
      const q = P(hit)
      c.strokeStyle = '#38bdf8'
      c.lineWidth = 2.5
      c.beginPath(); c.arc(q.x, q.y, 12, 0, Math.PI * 2); c.stroke()
      c.fillStyle = '#38bdf8'
      c.beginPath(); c.arc(q.x, q.y, 2.5, 0, Math.PI * 2); c.fill()
    }
  }
  c.textAlign = 'left'
  c.textBaseline = 'top'
  c.font = '12px system-ui, sans-serif'
  c.fillStyle = '#64748b'
  c.fillText(pose ? 'move the mouse to look around the room · hold an icon in the box to open it' : 'move the mouse over the room to look around', r.x + 10, r.y + 8)
  c.textAlign = 'start'
  c.textBaseline = 'alphabetic'
}

/**
 * Front-on view of the screen plane: the monitor, the panels, pins, and the
 * patch the HUD currently covers. Shows the world-locked layout without
 * glasses, and why content outside the monitor is only visible on a head turn.
 */
function drawWall() {
  const W = 576, H = 230
  fitCanvas(wallCanvas, wctx, W, H)
  wctx.fillStyle = '#070b0f'
  wctx.fillRect(0, 0, W, H)
  const s = screenSetup()
  const tl = screenPoint(s, 0, 0), br = screenPoint(s, s.pxW, s.pxH)
  const spanX = (br[0] - tl[0]) / 2 + settings.panelGapCm + 22
  const midY = (tl[1] + br[1]) / 2
  const k = Math.min(W / (2 * spanX), H / (tl[1] - br[1] + 2 * settings.panelGapCm + 16))
  const X = (x: number) => W / 2 + x * k
  const Y = (y: number) => H / 2 - (y - midY) * k

  wctx.fillStyle = '#0f1d2b'
  wctx.strokeStyle = '#38bdf8'
  wctx.lineWidth = 1.5
  wctx.fillRect(X(tl[0]), Y(tl[1]), (br[0] - tl[0]) * k, (tl[1] - br[1]) * k)
  wctx.strokeRect(X(tl[0]), Y(tl[1]), (br[0] - tl[0]) * k, (tl[1] - br[1]) * k)
  wctx.fillStyle = '#38bdf8'
  wctx.beginPath(); wctx.arc(X(0), Y(0), 3, 0, Math.PI * 2); wctx.fill()

  wctx.font = '11px ui-monospace, Consolas, monospace'
  wctx.textAlign = 'center'
  wctx.textBaseline = 'middle'
  if (settings.mode === 'halo') {
    for (const v of halo.views()) {
      wctx.fillStyle = v.def.id === halo.focus.focused ? '#4ade80' : v.unseen ? '#fbbf24' : v.pending ? '#e2e8f0' : '#64748b'
      wctx.fillText(v.pending ? `● ${v.def.label} ${v.pending}` : `· ${v.def.label}`, X(v.anchor[0]), Y(v.anchor[1]))
    }
  }
  const ps = settings.mode === 'halo' ? [] : panels.length ? panels : buildPanels()
  for (const p of ps) {
    const focused = p.id === focus.focused && settings.mode === 'panels'
    wctx.fillStyle = focused ? '#4ade80' : '#94a3b8'
    wctx.fillText(p.id, X(p.anchor[0]), Y(p.anchor[1]))
    wctx.fillRect(X(p.anchor[0]) - 2, Y(p.anchor[1]) + 8, 4, 4)
  }
  wctx.fillStyle = '#fbbf24'
  for (const p of settings.pins) wctx.fillText('★', X(p[0]), Y(p[1]))

  if (pose) {
    const pts = hudFootprint(pose, hudModel(), ROWS * LINE_H)
    if (pts.every(Boolean)) {
      wctx.strokeStyle = '#4ade80'
      wctx.fillStyle = 'rgba(74, 222, 128, 0.08)'
      wctx.beginPath()
      pts.forEach((p, i) => (i ? wctx.lineTo(X(p![0]), Y(p![1])) : wctx.moveTo(X(p![0]), Y(p![1]))))
      wctx.closePath()
      wctx.fill()
      wctx.stroke()
    }
    wctx.strokeStyle = '#64748b'
    wctx.beginPath(); wctx.arc(X(pose.t[0]), Y(pose.t[1]), 6, 0, Math.PI * 2); wctx.stroke()
  }
  wctx.textAlign = 'start'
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
  el('face').textContent = settings.sim ? (pose ? 'simulated' : 'sim: move the mouse') : pose ? 'tracking' : face ? 'no face' : 'loading model…'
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
  el('aimval').textContent = `yaw ${f1(settings.aim.yaw)}°  pitch ${f1(settings.aim.pitch)}°  roll ${f1(settings.aim.roll)}°  fov ${settings.hfovDeg}°`
  el('focus').textContent = settings.mode === 'panels' ? (focus.focused ?? 'none') : '-'
  el('inboxcount').textContent = `${inbox.messages.length} messages · ${inbox.unread} unread`
  el('pincount').textContent = `${settings.pins.length} pins`
  el('halo-open').textContent = halo.open ? `${halo.open.label}${halo.isTalking ? ' · talking' : ''}` : 'none'
  el('halo-slots').textContent = halo.describe().map(d => `${d.label} ${d.pending}${d.unseen ? ` (${d.unseen} new)` : ''}`).join(' · ')
  el('halo-claude').textContent = lastAssist
  el('halo-live').textContent = Object.entries(haloSources).map(([slot, src]) => `${slot}: ${src}`).join(' · ') || 'none (mocks)'
  el('halo-mic').textContent = micState
  el('halo-imu').textContent = imuAsked && performance.now() - imuLastAt < 1500 ? 'streaming' : imuState
  el('halo-hands-state').textContent = !settings.haloHands ? ''
    : `${handState} · ${wantHands() ? handSeen || 'starting' : 'runs while a card or the Roam list is open'}`
  el('halo-icon-state').textContent = settings.haloCornerIcon ? `glasses: ${iconState}` : 'off: the glasses page stays all text'
  el('halo-log').textContent = halo.log.slice(0, 8).map(l => `${l.slot}: ${l.text}`).join('\n')
  for (const m of MODES) el(`mode-${m}`).classList.toggle('active', settings.mode === m)
  el('log').textContent = log.join('\n')
}

// ── Settings form ───────────────────────────────────────────────────────────

const NUMERIC: (keyof Settings)[] = ['widthCm', 'cameraAboveTopCm', 'depthScale', 'hfovDeg', 'outsetCm', 'panelGapCm', 'leadMs', 'haloBoxDeg', 'haloHoldMs', 'haloHandoffMs']
const BOOLEAN: (keyof Settings)[] = ['outline', 'status', 'smooth', 'footprint', 'sim', 'gestures', 'haloHands', 'haloFocus', 'haloRingOnly', 'haloImu', 'haloCornerIcon']

function setBool(k: (typeof BOOLEAN)[number], v: boolean) {
  (settings[k] as boolean) = v
  el<HTMLInputElement>(`set-${k}`).checked = v
  saveSettings()
}

function setNum(k: (typeof NUMERIC)[number], v: number) {
  (settings[k] as number) = v
  el<HTMLInputElement>(`set-${k}`).value = String(v)
  saveSettings()
}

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
    input.addEventListener('change', () => setBool(k, input.checked))
  }
  for (const m of MODES) el(`mode-${m}`).addEventListener('click', () => setMode(m))
  el('btn-aim-reset').addEventListener('click', () => {
    settings.aim = { yaw: 0, pitch: 0, roll: 0 }
    settings.aimFrom = 'none'
    settings.haloSight = null
    saveSettings()
    note('aim reset (and the Halo sight line)')
  })
  el('btn-calib').addEventListener('click', () => {
    calibSamples = []
    calibMsg = null
    setMode('calib')
  })
  el('btn-full').addEventListener('click', toggleFullscreen)
  el('btn-cam').addEventListener('click', () => { if (cameraStarted) void startCamera(); else wantCamera() })
  el('btn-hide').addEventListener('click', togglePanel)

  const notesBox = el<HTMLTextAreaElement>('notes')
  notesBox.value = notes.text
  notesBox.addEventListener('input', () => {
    notes.text = notesBox.value
    try { localStorage.setItem(NOTES_KEY, notes.text) } catch { /* private window */ }
  })
  const notifyText = el<HTMLInputElement>('notify-text')
  const send = () => {
    const text = notifyText.value.trim()
    if (!text) return
    inbox.push({ from: 'laptop', text, at: Date.now() })
    notifyText.value = ''
  }
  el('btn-notify').addEventListener('click', send)
  notifyText.addEventListener('keydown', e => { if (e.key === 'Enter') send() })
  el('btn-demo').addEventListener('click', () => inbox.pushDemo(Date.now()))
  el('btn-pins').addEventListener('click', clearPins)
  el('notify-url').textContent = `curl -d "build passed" "${RELAY || `http://${location.host}`}/notify?from=CI"`
  el('halo-url').textContent = `curl -d "tests pass, open a PR?" "${RELAY || `http://${location.host}`}/notify?from=Claude%20Code&slot=repo"`
  el('btn-halo-restart').addEventListener('click', restartHalo)
  const pick = el<HTMLSelectElement>('set-halo-script')
  for (const s of SCRIPTS) pick.add(new Option(s.label, s.id))
  pick.value = settings.haloScript
  pick.addEventListener('change', () => { settings.haloScript = pick.value; saveSettings(); restartHalo() })
  const linkSlotPick = el<HTMLSelectElement>('halo-link-slot'), linkSrcPick = el<HTMLSelectElement>('halo-link-source')
  for (const d of halo.slots) linkSlotPick.add(new Option(d.label, d.id))
  const SOURCE_LABEL: Record<LinkSource, string> = { telegram: 'Telegram bot', 'claude-code': 'Claude Code (Spark)', discord: 'Discord channel', webhook: 'webhook (any app)', demo: 'demo script' }
  for (const s of LINK_SOURCES) linkSrcPick.add(new Option(SOURCE_LABEL[s], s))
  linkSlotPick.value = 'repo'
  linkSrcPick.value = 'claude-code'
  linkSlotPick.addEventListener('change', () => {
    const l = serverLinks[linkSlotPick.value]
    el('halo-link-state').textContent = l ? `${l.state} · ${l.detail}` : halo.linkOf(linkSlotPick.value) ? `${halo.linkOf(linkSlotPick.value)!.source}` : 'not linked'
    el('halo-link-how').textContent = l?.how ?? ''
  })
  el('btn-halo-link').addEventListener('click', () => void linkSlot(linkSlotPick.value, linkSrcPick.value as LinkSource))
  el('btn-halo-setup').addEventListener('click', runSetup)
  el('btn-halo-arrange').addEventListener('click', toggleArrange)
  el('btn-halo-icons-reset').addEventListener('click', resetIconPositions)
  const say = el<HTMLInputElement>('halo-say')
  say.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !say.value.trim()) return
    void haloSpeech(say.value.trim())
    say.value = ''
  })
}

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen()
}

function togglePanel() {
  document.body.classList.toggle('panel-hidden')
}

/** True when keys should go to a focused text field rather than the shortcuts. */
function typingInto(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false
  if (t.tagName === 'TEXTAREA' || t.isContentEditable) return true
  if (t.tagName !== 'INPUT') return false
  // Checkboxes and buttons keep the shortcuts, so Space still taps after you
  // click "sim". Without this, Space would toggle the checkbox instead.
  return !['checkbox', 'radio', 'button', 'submit', 'range', 'color'].includes((t as HTMLInputElement).type)
}

document.addEventListener('keydown', e => {
  if (typingInto(e.target)) return
  const mode = settings.mode
  if (e.code === 'Space') { e.preventDefault(); onInput('click', 'unknown') }
  else if (mode === 'halo' && e.key === 't') { if (!e.repeat) keyInput('hold') }
  else if (mode === 'halo' && (e.key === 'y' || e.key === 'x')) {
    // Without tracking, Y / X stand in for the glasses' nod down / chin up (with their cancel and undo lines).
    const now = performance.now()
    if (settings.haloRingOnly || !pose) { if (halo.imuGesture(e.key === 'y' ? 'down' : 'up', now)) note(`halo: ${e.key === 'y' ? 'nod down' : 'chin up'} (key)`) }
    else if (grab.gesture(e.key === 'y' ? 'nod' : 'shake', now, true)) note(`grab: ${e.key === 'y' ? 'nod' : 'shake'} (key)`)
    else if (halo.gesture(e.key === 'y' ? 'nod' : 'shake', now, true)) note(`halo: ${e.key === 'y' ? 'nod' : 'shake'} (key)`)
  }
  else if (mode === 'halo' && e.key === 'n') { const it = halo.feed?.skip(performance.now()); if (it) halo.add(it) }
  // While arranging: R resets the icon positions, Esc cancels a move or finishes.
  else if (mode === 'halo' && halo.arranging && e.key === 'r') resetIconPositions()
  else if (mode === 'halo' && halo.arranging && e.key === 'Escape') {
    if (halo.dragging) halo.dragCancel(performance.now())
    else halo.endArrange(performance.now())
  }
  else if (mode === 'halo' && e.key === 'r') restartHalo()
  else if (e.key === 'g') startTake()
  else if (e.key === 'k') saveHudStill()
  else if (mode === 'halo' && e.key === 'w') { setBool('haloFocus', !settings.haloFocus); note(`halo: focus mode ${settings.haloFocus ? 'on' : 'off'}`) }
  else if (mode === 'halo' && e.key === 'b') { halo.activity(performance.now()); note('halo: busy (B)') }
  else if (mode === 'halo' && e.key === 'u') { settings.haloOnboarded = false; restartHalo() }
  else if (mode === 'halo' && e.key === 'a') toggleArrange()
  // L ("leave the desk"): stay in Roam on/off, so the Roam to Desk hand-off plays without walking away.
  else if (mode === 'halo' && e.key === 'l') { setBool('haloRingOnly', !settings.haloRingOnly); note(`halo: ${settings.haloRingOnly ? 'Roam (stacked list)' : 'Desk (icons when the webcam sees you)'}`) }
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault()
    const dir = e.key === 'ArrowUp' ? -1 : 1
    if (mode === 'halo') onInput(dir === -1 ? 'scrollUp' : 'scrollDown', 'unknown')
    else if (mode === 'panels' && focus.focused) panelScroll(focus.focused, dir)
    else if (mode === 'doc') doc.scrollBy({ top: dir * 120, behavior: 'smooth' })
    else if (mode === 'map') settings.map = panBy(settings.map, 0, -dir * 80)
  }
  else if (mode === 'map' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) settings.map = panBy(settings.map, e.key === 'ArrowLeft' ? 80 : -80, 0)
  else if (mode === 'map' && (e.key === '+' || e.key === '=' || e.key === '-')) zoomMap(e.key === '-' ? -0.5 : 0.5)
  else if (e.key === 'Backspace') undoCalib()
  else if (e.key === 'f') toggleFullscreen()
  else if (e.key === 'h') togglePanel()
  else if (e.key === 'o') setBool('outline', !settings.outline)
  else if (e.key === 's') setBool('status', !settings.status)
  else if (e.key === 'v') setBool('footprint', !settings.footprint)
  else if (e.key === 'm') { setBool('sim', !settings.sim); if (!settings.sim) wantCamera() }
  else if (e.key === 'p') dropPin()
  else if (e.key === 'c') clearPins()
  else if (e.key === 'n') inbox.pushDemo(Date.now())
  else if (e.key >= '1' && e.key <= String(MODES.length)) setMode(MODES[Number(e.key) - 1])
})

function keyInput(kind: GlassesInput) {
  kindFromKeyboard = true
  try { onInput(kind, 'unknown') } finally { kindFromKeyboard = false }
}

document.addEventListener('keyup', e => {
  if (settings.mode === 'halo' && e.key === 't') keyInput('holdRelease')
})

document.addEventListener('pointermove', e => {
  mouseScreen = clientToScreen(e.clientX, e.clientY)
  if (PREVIEW && room) mouseRoom = room.view.toWorld(e.clientX, e.clientY)
})

// ── Main loop ───────────────────────────────────────────────────────────────

/** Everything but drawing: pose, gestures, the mode's layer, the frame to the glasses. */
function tick(now: number, bgFrame?: VideoFrame) {
  track(now, bgFrame)
  feedGestures(now)
  updateLayer()
  // Halo ended a hold by itself (15 s limit): close the mic too.
  if (micVia && !halo.isTalking && !grab.pointing) closeMic()
  sendGaze(now)
  sendFrame(now)
}

// ── Hidden page ─────────────────────────────────────────────────────────────
// requestAnimationFrame and requestVideoFrameCallback stop while the tab is in
// the background, the window is minimized, or (Windows) it is fully covered,
// e.g. by Blender during the demo: tracking and the HUD would freeze. While
// hidden, Chrome's MediaStreamTrackProcessor hands over each camera frame as
// it arrives, with no rendering involved, and each one runs tick(). A tab
// using the camera is also exempt from Chrome's tab freezing and discarding.

interface TrackProcessor { readable: ReadableStream<VideoFrame> }
const TrackProcessorCtor = (globalThis as { MediaStreamTrackProcessor?: new (init: { track: MediaStreamTrack; maxBufferSize?: number }) => TrackProcessor }).MediaStreamTrackProcessor
let bgTrack: MediaStreamTrack | null = null
let bgTicks = 0

async function runHidden() {
  const cam = (video.srcObject as MediaStream | null)?.getVideoTracks()[0]
  if (bgTrack || !cam || cam.readyState !== 'live') return
  if (!TrackProcessorCtor) { note('page hidden: tracking pauses (no MediaStreamTrackProcessor in this browser)'); return }
  const track = cam.clone()
  bgTrack = track
  bgTicks = 0
  const reader = new TrackProcessorCtor({ track, maxBufferSize: 1 }).readable.getReader()
  try {
    while (bgTrack === track) {
      const { value, done } = await reader.read()
      if (done || !value) break
      try { if (document.hidden) { tick(performance.now(), value); bgTicks++ } } finally { value.close() }
    }
  } catch (e) {
    note(`background tracking stopped: ${e}`)
  } finally {
    reader.cancel().catch(() => {})
    track.stop()
    if (bgTrack === track) bgTrack = null
  }
}

function stopHidden() {
  const t = bgTrack
  bgTrack = null
  t?.stop()
  if (t) note(`page visible again (${bgTicks} frames tracked while hidden)`)
}

document.addEventListener('visibilitychange', () => { if (document.hidden) void runHidden(); else stopHidden() })

let lastPanel = 0
function frame() {
  const now = performance.now()
  tick(now)
  drawStage()
  drawOverlay()
  if (PREVIEW) drawRoom()
  drawHudPreview()
  if (now - lastPanel > 100) {
    lastPanel = now
    drawLandmarks()
    drawWall()
    renderPanel(now)
  }
  requestAnimationFrame(frame)
}

bindSettings()
{ // ?mode=halo (jeffxr.pages.dev/halo's Pair button): open in that mode
  const m = QUERY.get('mode') as Mode | null
  if (m && MODES.includes(m) && m !== settings.mode) setMode(m)
}
bindPairing()
bindMap()
renderDoc()
showStage()
watchVideoFrames()
if (PREVIEW) note('preview: the mouse is your head; "use my webcam" or M for the camera')
else wantCamera()
requestAnimationFrame(frame)
