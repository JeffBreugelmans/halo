/**
 * GLASSES — the thin client. Runs in the Even App WebView on the phone, loaded
 * from the laptop's dev server via the EvenHub QR (`npm run glasses`).
 *
 * It does three things and nothing else:
 *  1. pushes whatever frame text the tracker sends to the G2 (latest wins:
 *     a frame that arrives mid-push replaces any older pending one, so the
 *     glasses never work through a backlog of stale poses),
 *  2. reports each push back (seq, ok, push time, fps) for latency numbers,
 *  3. forwards touchpad input to the tracker.
 *
 * In a plain desktop browser, SDK 0.0.14 hands back a stub bridge whose calls
 * fail (create=1, every push fails) rather than hanging as the headgames notes
 * describe for older versions. The relay part still works, so a second
 * browser tab on glasses.html is a phone stand-in for testing the pipe.
 */
import { waitForEvenAppBridge, type EvenAppBridge } from '@evenrealities/even_hub_sdk'
import { Display } from '../g2/display'
import { inputSource, normalize } from '../g2/input'
import { RelayLink } from '../shared/link'
import type { GlassesInput, InputSource, ToGlasses, ToTracker } from '../shared/protocol'
import '../ui.css'

let bridge: EvenAppBridge | null = null
let display: Display | null = null

let pending: { seq: number; text: string } | null = null
let pumping = false
let lastText = ' '
let framesIn = 0
let lastPushMs = 0

const el = (id: string) => document.getElementById(id) as HTMLElement
const log: string[] = []
function note(msg: string) {
  log.unshift(`${new Date().toLocaleTimeString()}  ${msg}`)
  if (log.length > 30) log.pop()
  console.log('[glasses]', msg)
}

const link = new RelayLink<ToGlasses, ToTracker>('glasses', onMessage, state => {
  if (state === 'open') link.send({ t: 'status', bridge: bridge ? 'ready' : 'waiting' })
})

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
  }
}

/** Single-flight, latest-wins push loop (display.ts rule 2). */
async function pump() {
  if (pumping || !display) return
  pumping = true
  try {
    while (pending) {
      const f = pending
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

function forward(kind: GlassesInput, source: InputSource = 'unknown') {
  link.send({ t: 'input', kind, source })
}

async function boot() {
  note('waiting for bridge…')
  bridge = await waitForEvenAppBridge()
  note('bridge ready')

  // Events first, so double-tap exits even before the page exists (headgames rule 7).
  bridge.onEvenHubEvent(raw => {
    const ev = normalize(raw)
    switch (ev.kind) {
      case 'imu':
        return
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
  el('frames').textContent = `${framesIn} in · ${display?.pushOk ?? 0} ok · ${display?.pushFail ?? 0} failed`
  el('fps').textContent = `${(display?.fps() ?? 0).toFixed(1)} fps · last push ${lastPushMs.toFixed(0)} ms`
  el('frame').textContent = lastText
  el('log').textContent = log.join('\n')
}, 150)

void boot()
