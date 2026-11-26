/**
 * IMU PROBE (imu.html): what does the G2's IMU actually report?
 *
 * Runs in the Even App WebView like glasses.html (`npm run imu` prints the
 * QR). The SDK offers `imuControl(on, pace)` and sysEvents with
 * `imuData: { x, y, z }`, and documents neither the units nor the axes. This
 * page shows the live numbers on the phone and on the glasses, runs the
 * glasses-only gesture detector (src/tracker/imuGesture.ts) on them live, and
 * records labelled takes (nod down, chin up, quick shake, slow look, tilt,
 * look down, walking, still) for analyze.ts, which says which axis is pitch,
 * which way is down, the units, and thresholds that fit his nods.
 *
 * Recording: pick a label on the phone, or swipe on the ring/temple, then tap
 * (phone button, ring or temple). A 3 s countdown, then the take records for
 * the label's length. A tap during either cancels. Takes are kept in
 * localStorage, and "save to laptop" writes recordings/imu-<time>.json and
 * .csv on the dev server (a WebView download may go nowhere).
 *
 * Bridge rules from headgames still hold: one bridge call at a time (pump()),
 * a typeless event is a click (normalize), double-tap always exits.
 */
import { ImuReportPace, waitForEvenAppBridge, type EvenAppBridge } from '@evenrealities/even_hub_sdk'
import { Display } from '../g2/display'
import { normalize } from '../g2/input'
import { hudSafe } from '../shared/hud'
import { IMU_RECORDING_PATH } from '../shared/protocol'
import { IMU_GESTURE, IMU_PACE, ImuGestures, imuAngles, type ImuGesture } from '../tracker/imuGesture'
import { LABELS, analyze, configLine, toCsv, type Take } from './analyze'
import '../ui.css'

const COUNTDOWN_MS = 3000
const STORE_KEY = 'spatialg2.imuTakes'

const el = (id: string) => document.getElementById(id) as HTMLElement
const log: string[] = []
function note(msg: string) {
  log.unshift(`${new Date().toLocaleTimeString()}  ${msg}`)
  if (log.length > 30) log.pop()
  console.log('[imu]', msg)
}

let bridge: EvenAppBridge | null = null
let display: Display | null = null

// ── Bridge calls, one at a time ─────────────────────────────────────────────

let paceWanted: number | null = null
let paceOn = 0
let hudPending: string | null = null
let pumping = false

async function pump() {
  if (pumping || !display || !bridge) return
  pumping = true
  try {
    while (paceWanted !== null || hudPending !== null) {
      if (paceWanted !== null) {
        const p = paceWanted
        paceWanted = null
        try {
          if (paceOn) await bridge.imuControl(false)
          const ok = await bridge.imuControl(true, p as ImuReportPace)
          paceOn = ok ? p : 0
          note(`imuControl(true, ${p}) = ${ok}`)
          if (!ok) el('imu').textContent = `imuControl refused at pace ${p}`
        } catch (e) {
          paceOn = 0
          note(`imuControl failed: ${e}`)
          el('imu').textContent = `imuControl failed: ${String(e).slice(0, 60)}`
        }
        resetRate()
        continue
      }
      const text = hudPending!
      hudPending = null
      await display.push(text)
    }
  } finally {
    pumping = false
  }
}

// ── Live numbers ────────────────────────────────────────────────────────────

const live = new ImuGestures(IMU_GESTURE)
let last: { x: number; y: number; z: number } | null = null
let stamps: number[] = []
let total = 0
let range = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] }
let lastGesture: { g: ImuGesture; at: number } | null = null

function resetRate() { stamps = []; total = 0 }
function resetRange() { range = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] } }

function onSample(x: number, y: number, z: number) {
  const t = performance.now()
  last = { x, y, z }
  total++
  stamps.push(t)
  while (stamps.length && t - stamps[0] > 1000) stamps.shift()
  ;[x, y, z].forEach((v, i) => { range.lo[i] = Math.min(range.lo[i], v); range.hi[i] = Math.max(range.hi[i], v) })
  const g = live.push({ t, x, y, z })
  if (g) { lastGesture = { g, at: t }; note(`detector: ${g}`) }
  if (rec?.phase === 'recording') rec.samples.push([Math.round(t - rec.t0), x, y, z])
}

// ── Takes ───────────────────────────────────────────────────────────────────

let takes: Take[] = loadTakes()
let selected = 0
let rec: { label: number; phase: 'countdown' | 'recording'; t0: number; samples: Take['samples'] } | null = null
let lastResult = ''

function loadTakes(): Take[] {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as Take[] } catch { return [] }
}
function storeTakes() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(takes)) } catch (e) { note(`could not keep takes in storage: ${e}`) }
}

/** Tap: start the selected label's take, or cancel the one under way. */
function tapRecord(label = selected) {
  if (rec) { note(`cancelled ${LABELS[rec.label].id}`); rec = null; return }
  if (!paceOn) { note('the IMU is not on yet'); return }
  selected = label
  rec = { label, phase: 'countdown', t0: performance.now() + COUNTDOWN_MS, samples: [] }
  renderLabels()
}

function tickRecording() {
  if (!rec) return
  const now = performance.now()
  if (rec.phase === 'countdown' && now >= rec.t0) { rec.phase = 'recording'; rec.t0 = now }
  if (rec.phase === 'recording' && now - rec.t0 >= LABELS[rec.label].ms) {
    const l = LABELS[rec.label]
    takes.push({ label: l.id, pace: paceOn, at: new Date().toISOString(), samples: rec.samples })
    rec = null
    storeTakes()
    const a = renderAnalysis()
    const r = a.takes.at(-1)!
    lastResult = `take ${takes.length}: ${r.fired.join(', ') || 'nothing fired'} ${r.ok ? '(as expected)' : '(not as expected)'}`
    note(`${lastResult}, ${takes.at(-1)!.samples.length} samples`)
  }
}

// ── Output ──────────────────────────────────────────────────────────────────

const fmt = (v: number) => (Math.abs(v) < 10 ? v.toFixed(2) : v.toFixed(1))
const signed = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`

function hudText(): string {
  const now = performance.now()
  const l = LABELS[selected]
  const lines = [`IMU probe · pace ${paceOn || '-'} · ${stamps.length}/s`, '']
  if (last) {
    lines.push(`x ${fmt(last.x)}   y ${fmt(last.y)}   z ${fmt(last.z)}`)
    lines.push(`pitch ${signed(live.last.pitch)}   roll ${signed(live.last.roll)}  (from rest)`)
  } else lines.push('no samples yet', '')
  lines.push(lastGesture && now - lastGesture.at < 3000 ? `detector: ${lastGesture.g === 'down' ? 'nod down' : 'chin up'}` : 'detector: -', '')
  if (rec?.phase === 'countdown') lines.push(`${LABELS[rec.label].text} in ${Math.ceil((rec.t0 - now) / 1000)}`)
  else if (rec) lines.push(`recording: ${LABELS[rec.label].text}  ${((now - rec.t0) / 1000).toFixed(1)} s`)
  else lines.push(lastResult || `next: ${l.text}`)
  lines.push('', `takes ${takes.length} · tap record · swipe label`)
  return lines.map(s => hudSafe(s)).join('\n')
}

function renderLabels() {
  const box = el('labels')
  box.innerHTML = ''
  LABELS.forEach((l, i) => {
    const b = document.createElement('button')
    b.textContent = `${l.text} (${l.ms / 1000} s)`
    b.className = i === selected ? 'sel' : ''
    b.onclick = () => tapRecord(i)
    box.appendChild(b)
  })
}

function renderAnalysis() {
  const a = analyze(takes)
  el('analysis').textContent = takes.length
    ? [`${a.rate} samples/s · ${a.units.why}`, `suggested IMU_GESTURE: ${configLine(a.config)}`, ...a.notes].join('\n')
    : 'No takes yet. Record each label two or three times.'
  const rows = a.takes.map(r => `<tr><td>#${r.take}</td><td>${r.label}</td><td class="${r.ok ? 'good' : 'bad'}">${r.fired.join(', ') || '-'}</td><td>down ${r.maxDown}°</td><td>up ${r.maxUp}°</td><td>roll ${r.maxRoll}°</td></tr>`)
  el('takes').innerHTML = rows.reverse().join('')
  return a
}

function download(name: string, text: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

function wireUi() {
  const pace = el('pace') as HTMLSelectElement
  for (const p of Object.values(ImuReportPace).filter((v): v is number => typeof v === 'number')) {
    const o = document.createElement('option')
    o.value = String(p); o.textContent = `P${p}`
    if (p === IMU_PACE) o.selected = true
    pace.appendChild(o)
  }
  pace.onchange = () => { paceWanted = Number(pace.value); void pump() }
  el('reset-range').onclick = resetRange
  el('undo').onclick = () => { takes.pop(); storeTakes(); lastResult = ''; renderAnalysis() }
  const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  el('json').onclick = () => download(`imu-${stamp()}.json`, JSON.stringify({ takes }, null, 1), 'application/json')
  el('csv').onclick = () => download(`imu-${stamp()}.csv`, toCsv(takes), 'text/csv')
  el('save').onclick = async () => {
    try {
      const r = await fetch(IMU_RECORDING_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ takes }) })
      const j = (await r.json()) as { saved?: string; error?: string }
      note(j.saved ? `saved on the laptop: ${j.saved}` : `save failed: ${j.error ?? r.status}`)
    } catch (e) { note(`save failed: ${e}`) }
  }
  renderLabels()
  renderAnalysis()
}

setInterval(() => {
  tickRecording()
  el('bridge').textContent = bridge ? `ready · create ${display?.createStatus ?? '-'}` : 'waiting (open this page from the Even App)'
  el('imu').textContent = paceOn ? `on · pace ${paceOn} · ${stamps.length} samples/s · ${total} total` : el('imu').textContent || 'off'
  if (last) {
    el('raw').textContent = `x ${fmt(last.x)}  y ${fmt(last.y)}  z ${fmt(last.z)}  |v| ${fmt(Math.hypot(last.x, last.y, last.z))}`
    el('range').textContent = ['x', 'y', 'z'].map((k, i) => `${k} ${fmt(range.lo[i])}…${fmt(range.hi[i])}`).join('  ')
    const a = imuAngles({ t: 0, ...last })
    el('angles').textContent = `as configured (${IMU_GESTURE.units}, pitch ${IMU_GESTURE.pitchAxis}, roll ${IMU_GESTURE.rollAxis}): pitch ${signed(a.pitch)} roll ${signed(a.roll)}`
  }
  el('detector').textContent = lastGesture ? `${lastGesture.g} ${((performance.now() - lastGesture.at) / 1000).toFixed(1)} s ago` : '-'
  el('prompt').textContent = rec?.phase === 'countdown' ? `${LABELS[rec.label].text} in ${Math.ceil((rec.t0 - performance.now()) / 1000)}…`
    : rec ? `recording: ${LABELS[rec.label].text}` : lastResult || `selected: ${LABELS[selected].text}`
  el('log').textContent = log.join('\n')
}, 100)

// The glasses get a new frame 4 times a second at most (a full-screen push runs ~6 fps).
setInterval(() => { if (display) { hudPending = hudText(); void pump() } }, 250)

async function boot() {
  wireUi()
  bridge = await waitForEvenAppBridge()
  note('bridge ready')
  // Events first, so double-tap exits even before the page exists.
  bridge.onEvenHubEvent(raw => {
    const ev = normalize(raw)
    switch (ev.kind) {
      case 'imu': return onSample(ev.x, ev.y, ev.z)
      case 'double': void bridge!.imuControl(false).catch(() => {}); void bridge!.shutDownPageContainer(1); return
      case 'click': return tapRecord()
      case 'scrollUp': if (!rec) { selected = (selected + LABELS.length - 1) % LABELS.length; lastResult = ''; renderLabels() } return
      case 'scrollDown': if (!rec) { selected = (selected + 1) % LABELS.length; lastResult = ''; renderLabels() } return
    }
  })
  const d = new Display(bridge, { containerName: 'imuprobe' })
  const created = await d.create('IMU probe - starting')
  display = d
  note(`page create=${created}`)
  paceWanted = IMU_PACE
  void pump()
}

void boot()
