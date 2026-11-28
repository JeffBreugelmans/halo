/**
 * End-to-end smoke test, no glasses needed: `npm run smoke`.
 *
 * 1. Starts its own Vite dev server (relay + /notify included) on a free port.
 * 2. Relay: pages and modules load, HMR socket coexists, frames and input are
 *    forwarded both ways, and every /notify form plus its errors behave.
 * 3. Browser (skipped if no Chrome/Edge is found; set CHROME_PATH to override):
 *    loads tracker.html in headless Chrome with a fake camera and the SIMULATED
 *    HEAD, while a fake glasses client on the relay records the frames the
 *    tracker sends. Each check asserts on those frames, i.e. on exactly what
 *    the real glasses would be asked to show.
 *
 * Screenshots and HUD previews go to a temp folder printed at the end.
 * Exit code 0 = all passed.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { WebSocket } from 'ws'

const root = fileURLToPath(new URL('..', import.meta.url))
const wait = ms => new Promise(r => setTimeout(r, ms))
const until = async (fn, ms = 2500) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(25) } return false }

let fails = 0
const ok = (cond, name, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  — ${extra}` : ''}`)
  if (!cond) fails++
}

// ── Server ──────────────────────────────────────────────────────────────────

// Keep the smoke server off the real services: no Claude or OpenAI spend, and
// no second reader of the Telegram / Discord bots next to a running `npm run dev`
// (vite.config.ts skips .env.local when HALO_SMOKE is set).
process.env.HALO_SMOKE = '1'
for (const k of Object.keys(process.env)) if (/^(ANTHROPIC_|OPENAI_|TELEGRAM_|DISCORD_|HALO_(STT_URL|LIVE_SLOTS|MODEL))/.test(k)) delete process.env[k]

const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'error', server: { port: 4199, strictPort: false, host: '127.0.0.1' } })
await server.listen()
const PORT = server.config.server.port ?? server.httpServer.address().port
const addr = server.httpServer.address()
const port = typeof addr === 'object' && addr ? addr.port : PORT
const BASE = `http://127.0.0.1:${port}`
const WSB = `ws://127.0.0.1:${port}`
console.log(`dev server on ${BASE}\n`)

function open(url, protocols) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, protocols)
    const msgs = []
    ws.on('message', d => { try { msgs.push(JSON.parse(d.toString())) } catch { /* not JSON */ } })
    ws.once('open', () => resolve({ ws, msgs }))
    ws.once('error', reject)
    ws.once('close', () => resolve({ ws, msgs, closed: true }))
  })
}

async function relayChecks() {
  console.log('── relay + /notify')
  for (const p of ['/tracker.html', '/glasses.html', '/capture.html', '/src/tracker/main.ts', '/src/glasses/main.ts', '/src/capture/main.ts', '/src/tracker/map.ts',
    '/docs/PLAN.md?raw', '/README.md?raw', '/mediapipe/face_landmarker.task']) {
    const r = await fetch(BASE + p)
    await r.arrayBuffer()
    ok(r.status === 200, `GET ${p}`, String(r.status))
  }
  const hmr = await open(`${WSB}/`, 'vite-hmr')
  ok(await until(() => hmr.msgs.some(m => m.type === 'connected')), 'Vite HMR socket coexists with the relay')
  hmr.ws.close()
  const bad = await open(`${WSB}/relay?role=nope`).catch(e => ({ error: e }))
  ok(!!bad.error || bad.closed, 'relay rejects an unknown role')

  const tr = await open(`${WSB}/relay?role=tracker`)
  const gl = await open(`${WSB}/relay?role=glasses`)
  ok(await until(() => gl.msgs.some(m => m.t === 'peers' && m.tracker === 1 && m.glasses === 1)), 'peers announced')
  tr.ws.send(JSON.stringify({ t: 'frame', seq: 1, text: 'hello' }))
  ok(await until(() => gl.msgs.some(m => m.t === 'frame' && m.text === 'hello')), 'tracker → glasses')
  gl.ws.send(JSON.stringify({ t: 'input', kind: 'click', source: 'ring' }))
  ok(await until(() => tr.msgs.some(m => m.t === 'input' && m.source === 'ring')), 'glasses → tracker (with source)')

  // Capture page path: a viewer joins late and gets the last frame, hears the
  // glasses' confirmations, and a source (another app's tap) reaches only it.
  const vw = await open(`${WSB}/relay?role=viewer`)
  ok(await until(() => vw.msgs.some(m => m.t === 'frame' && m.text === 'hello')), 'viewer gets the last frame on join')
  gl.ws.send(JSON.stringify({ t: 'shown', seq: 1, ok: true, pushMs: 5, fps: 6 }))
  ok(await until(() => vw.msgs.some(m => m.t === 'shown' && m.seq === 1)), 'viewer hears glasses confirmations')
  const src = await open(`${WSB}/relay?role=source`)
  src.ws.send(JSON.stringify({ t: 'frame', seq: 9, text: 'other app' }))
  ok(await until(() => vw.msgs.some(m => m.t === 'frame' && m.text === 'other app')), 'source → viewer')
  vw.ws.send(JSON.stringify({ t: 'input', kind: 'double' }))
  await new Promise(r => setTimeout(r, 100))
  ok(!gl.msgs.some(m => m.text === 'other app') && !tr.msgs.some(m => m.text === 'other app' || m.kind === 'double'), 'source and viewer never reach tracker or glasses')
  src.ws.close(); vw.ws.close()

  const notifs = () => tr.msgs.filter(m => m.t === 'notify')
  const req = async (method, path, body) => {
    const r = await fetch(BASE + path, { method, body })
    const text = await r.text()
    let j = null; try { j = JSON.parse(text) } catch { /* not JSON */ }
    return { status: r.status, j }
  }
  let r = await req('GET', '/notify?text=hi&from=me')
  ok(r.j?.delivered === 1 && await until(() => notifs().some(n => n.text === 'hi')), 'GET /notify delivered')
  r = await req('POST', '/notify?from=CI', 'build passed')
  ok(r.j?.delivered === 1 && await until(() => notifs().some(n => n.from === 'CI')), 'POST text /notify delivered')
  r = await req('POST', '/notify', JSON.stringify({ from: 'json', text: 'from json' }))
  ok(r.j?.delivered === 1 && await until(() => notifs().some(n => n.from === 'json')), 'POST JSON /notify delivered')
  ok((await req('POST', '/notify', '')).status === 400, 'empty /notify → 400')
  ok((await req('POST', '/notify', '{bad')).status === 400, 'bad JSON → 400')
  ok((await req('PUT', '/notify', 'x')).status === 405, 'PUT → 405')
  ok(!gl.msgs.some(m => m.t === 'notify'), 'glasses never get notify')
  tr.ws.close()
  ok(await until(() => gl.msgs.some(m => m.t === 'peers' && m.tracker === 0)), 'peers update on disconnect')
  ok((await req('GET', '/notify?text=x')).j?.delivered === 0, 'no tracker → delivered 0')
  gl.ws.close()
}

// ── Browser ─────────────────────────────────────────────────────────────────

function findChrome() {
  const c = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ]
  return c.find(p => p && existsSync(p))
}

/** Page size; the page is told the monitor is exactly this size, at (0, 0). */
const W = 1600, H = 900
/** Seeded settings: a 34 cm wide screen, camera 1 cm above it, panels 10 cm out. */
const SEED = { sim: true, mode: 'test', widthCm: 34, cameraAboveTopCm: 1, panelGapCm: 10, status: true, haloOnboarded: true }

/**
 * Mouse position (page px) that makes the simulated head look at world point
 * (x, y) cm on the screen plane. Inverts main.ts's screenPoint and its edge
 * stretch (outer 30% of each half ramps out to twice the distance).
 */
function mouseFor(x, y) {
  const hCm = SEED.widthCm * H / W
  const sx = (x / SEED.widthCm + 0.5) * W
  const sy = ((-SEED.cameraAboveTopCm - y) / hCm) * H
  const unstretch = (v, size) => {
    const u = (v - size / 2) / (size / 2), k = Math.abs(u)
    const a = k < 0.7 ? k : 0.7 + (k - 0.7) * (0.3 / 1.3)
    return size / 2 + Math.sign(u) * a * (size / 2)
  }
  return [unstretch(sx, W), unstretch(sy, H)]
}
/** Panel anchors as main.ts buildPanels() places them for SEED. */
function anchors() {
  const hCm = SEED.widthCm * H / W
  const tl = [-SEED.widthCm / 2, -SEED.cameraAboveTopCm], br = [SEED.widthCm / 2, -SEED.cameraAboveTopCm - hCm]
  const g = SEED.panelGapCm, h = tl[1] - br[1]
  return { clock: [tl[0] - g, tl[1] - h * 0.25], notes: [br[0] + g, tl[1] - h * 0.1], inbox: [0, tl[1] + g * 0.6] }
}
/** Halo icon anchors as halo.ts layout() places them for SEED. */
function haloAnchors() {
  const hCm = SEED.widthCm * H / W, g = SEED.panelGapCm
  const top = -SEED.cameraAboveTopCm, mid = top - hCm / 2, w = SEED.widthCm
  return { chat: [-w / 2 - g, mid], web: [w / 2 + g, mid], repo: [-w / 2 - g, top + g * 0.9], spark: [0, top + g * 0.9], events: [w / 2 + g, top + g * 0.9] }
}

async function browserChecks(chromePath, outDir) {
  console.log('\n── browser (headless, simulated head)')
  const profile = mkdtempSync(join(tmpdir(), 'spatialg2-chrome-'))
  const debugPort = 9300 + Math.floor(Math.random() * 500)
  const chrome = spawn(chromePath, [
    '--headless=new', `--remote-debugging-port=${debugPort}`, `--window-size=${W},${H}`,
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' })
  try {
    let target
    for (let i = 0; i < 60 && !target; i++) {
      try { target = (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find(t => t.type === 'page') } catch { await wait(200) }
    }
    if (!target) { ok(false, 'Chrome DevTools reachable'); return }
    const cdp = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise(r => cdp.once('open', r))
    let id = 0
    const pending = new Map(), exceptions = []
    cdp.on('message', d => {
      const m = JSON.parse(d.toString())
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return }
      if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
    })
    const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); cdp.send(JSON.stringify({ id: i, method, params })) })
    const js = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value
    const key = async (k, code) => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, text: k.length === 1 ? k : undefined })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code })
    }
    const mode = n => key(String(n), `Digit${n}`)
    const mouse = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    const look = ([x, y]) => mouse(...mouseFor(x, y))
    const settings = () => js(`JSON.parse(localStorage.getItem('spatialg2.settings'))`)
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(join(outDir, `${name}.png`), Buffer.from(r.result.data, 'base64'))
      const hud = await js(`document.getElementById('hud').toDataURL('image/png')`)
      if (hud) writeFileSync(join(outDir, `${name}-hud.png`), Buffer.from(hud.split(',')[1], 'base64'))
    }

    await send('Runtime.enable'); await send('Page.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false, screenWidth: W, screenHeight: H, positionX: 0, positionY: 0 })

    // Fake glasses: record every frame the tracker sends.
    const frames = []
    const icons = []
    const controls = []
    const cards = []
    const gl = new WebSocket(`${WSB}/relay?role=glasses`)
    gl.on('message', d => {
      const m = JSON.parse(d.toString())
      if (m.t === 'frame') frames.push(m.text)
      if (m.t === 'icon') icons.push(m.slot)
      if (m.t === 'controls') controls.push(m.c)
      if (m.t === 'card') cards.push(m.open)
    })
    await new Promise(r => gl.once('open', r))
    const tap = (kind, source) => gl.send(JSON.stringify({ t: 'input', kind, source }))
    const frame = () => frames.at(-1) ?? ''
    /** Wait until the latest frame satisfies fn. */
    const frameMatches = (fn, ms = 2500) => until(() => fn(frame()), ms)

    await send('Page.navigate', { url: `${BASE}/tracker.html` })
    await wait(2000)
    await js(`localStorage.setItem('spatialg2.settings', JSON.stringify(${JSON.stringify(SEED)})); true`)
    // Frames from the first load must not count as the reloaded page being up.
    frames.length = 0
    await send('Page.reload')
    await until(() => frames.length > 3, 8000)
    await wait(500)
    ok(frames.length > 3, 'tracker sends frames to the glasses')

    // Every mode renders, without NaN/undefined, looking straight at the screen centre.
    // The sim head exists only after a pointermove, so make sure one really happens.
    await mouse(W / 2 + 5, H / 2 + 5)
    await mouse(W / 2, H / 2)
    ok(await until(async () => (await js(`document.getElementById('face').textContent`)) === 'simulated'), 'sim head active')
    const MODES = ['test', 'readout', 'aim', 'calib', 'world', 'panels', 'map', 'doc', 'halo']
    for (let i = 0; i < MODES.length; i++) {
      await mode(i + 1)
      await wait(700)
      const s = await settings()
      ok(s.mode === MODES[i] && !/NaN|undefined|Infinity/.test(frame()), `mode ${MODES[i]} renders`)
      await shot(`mode-${i + 1}-${MODES[i]}`)
    }
    ok(await frameMatches(f => !f.includes('NO FACE') && f.trimEnd().split('\n').at(-1).includes('halo')), 'status row shows the mode, face present',
      JSON.stringify(frame().trimEnd().split('\n').at(-1)))

    // Look-to-expand on each panel.
    await mode(6)
    await fetch(`${BASE}/notify?from=smoke&text=${encodeURIComponent('first line\nsecond line')}`)
    for (let i = 0; i < 6; i++) await fetch(`${BASE}/notify?from=CI&text=build%20${i}%20passed`)
    const A = anchors()
    for (const [name, title] of [['clock', /── \d\d:\d\d:\d\d ──/], ['notes', /── notes 1\/\d ──/], ['inbox', /── inbox/]]) {
      await look(A[name])
      ok(await frameMatches(f => title.test(f)), `looking at ${name} expands it`)
      // The side panel refreshes every 100 ms, so poll it.
      ok(await until(async () => (await js(`document.getElementById('focus').textContent`)) === name), `${name} is the focused panel`)
      await shot(`panel-${name}`)
    }
    // Notes page 2: the line the scroll bar used to eat.
    await look(A.notes)
    await frameMatches(f => f.includes('notes 1/'))
    tap('click', 'unknown')
    ok(await frameMatches(f => f.includes('notes 2/')), 'tap turns the notes page')
    ok(await frameMatches(f => f.includes('room beside the monitor. Turn')), 'notes page 2 keeps the line next to the scroll bar')
    // The multi-line notification stayed on one row.
    await look(A.inbox)
    await frameMatches(f => f.includes('── inbox'))
    for (let i = 0; i < 6; i++) tap('scrollDown', 'left')
    ok(await frameMatches(f => f.includes('first line second line')), 'a multi-line /notify shows on one row')
    await mouse(W / 2, H / 2)
    ok(await frameMatches(f => !f.includes('──'), 3000), 'looking away collapses the panel')

    // Routing: untagged and temple swipes leave map; the ring zooms it.
    await mode(7)
    const z0 = (await settings()).map.zoom
    tap('scrollUp', 'ring')
    ok(await until(async () => (await settings()).map.zoom > z0), 'ring swipe zooms the map')
    tap('scrollDown', 'unknown')
    ok(await until(async () => (await settings()).mode !== 'map'), 'an untagged swipe leaves map mode')
    await mode(7)
    tap('scrollDown', 'left')
    ok(await until(async () => (await settings()).mode !== 'map'), 'a temple swipe leaves map mode')
    await mode(7)
    await mouse(W / 2, H / 3)
    await wait(500)
    ok(!/NaN|undefined/.test(frame()), 'map frame is clean after zoom')
    await shot('map')
    // Fully zoomed out: the world copies must fill the stage (check map-zoom1.png by eye
    // for lines across the oceans or a badly filled Antarctica).
    for (let i = 0; i < 8; i++) await key('-', 'Minus')
    await wait(400)
    ok((await settings()).map.zoom === 1 && !/NaN|undefined/.test(frame()), 'map at zoom 1 renders')
    await shot('map-zoom1')

    // Calibration: taps from one pose are rejected, aim/FOV unchanged. The head
    // is off-centre: from there an unchecked fit runs off (FOV 90°, roll -36° seen),
    // whereas from dead centre it would land near the old values by coincidence.
    await mode(4)
    await mouse(W * 0.72, H * 0.3)
    await wait(800)
    const before = await settings()
    ok(await frameMatches(f => f.includes('1/7') && [...f].filter(c => c === '◆').length === 1), 'calibration shows exactly one diamond')
    for (let i = 0; i < 3; i++) { await key(' ', 'Space'); await wait(150) }
    ok(await frameMatches(f => f.includes('4/7') && f.includes('swipe up: undo')), 'calib progress 4/7 with undo hint')
    tap('scrollUp', 'left')
    ok(await frameMatches(f => f.includes('3/7')), 'swipe up undoes a calib tap')
    tap('scrollDown', 'left')
    ok(await until(async () => (await settings()).mode !== 'calib'), 'swipe down leaves calibration')
    await mode(4)
    ok(await frameMatches(f => f.includes('3/7')), 'coming back to calibration keeps the taps')
    for (let i = 0; i < 5; i++) { await key(' ', 'Space'); await wait(150) } // 2 kept + 5 = 7
    ok(await frameMatches(f => f.includes('rejected')), 'a degenerate calibration is rejected on the glasses')
    const after = await settings()
    ok(JSON.stringify(after.aim) === JSON.stringify(before.aim) && after.hfovDeg === before.hfovDeg, 'rejected calibration leaves aim and FOV unchanged',
      `${JSON.stringify(after.aim)} ${after.hfovDeg}`)
    ok(after.mode === 'calib', 'stays in calibration after a rejection')
    ok(String(await js(`document.getElementById('calibres').textContent`)).startsWith('REJECTED'), 'Setup shows REJECTED')

    // Space taps even when a settings checkbox has focus (and doesn't toggle it).
    await mode(3)
    await js(`document.getElementById('set-outline').focus(); true`)
    const outline0 = (await settings()).outline
    await key(' ', 'Space')
    await wait(300)
    const s3 = await settings()
    ok(s3.mode === 'world' && s3.outline === outline0, 'Space captures aim while a checkbox has focus')

    // Hold toggles the status row and its checkbox together.
    const st0 = (await settings()).status
    tap('hold', 'unknown')
    ok(await until(async () => (await settings()).status !== st0), 'hold toggles status')
    ok((await js(`document.getElementById('set-status').checked`)) === !st0, 'status checkbox follows hold')
    tap('hold', 'unknown')

    // Double-tap is a no-op on the tracker.
    const m0 = (await settings()).mode
    tap('double', 'left')
    await wait(300)
    ok((await settings()).mode === m0, 'double-tap changes nothing on the tracker')

    // Sim off with no real face: the pose must drop, not freeze.
    await mode(6)
    await key('m', 'KeyM')
    ok(await frameMatches(f => f.includes('no face') || f.includes('NO FACE'), 3000), 'turning sim off without a face drops the pose (no freeze)')
    await key('m', 'KeyM')

    // Halo: a new item points an arrow at its icon, looking opens the card, a tap acts.
    await mode(9)
    await key('r', 'KeyR')
    await mouse(W / 2, H / 2)
    await wait(3000) // launch splash (SPLASH_MS 2600) covers the icons
    await fetch(`${BASE}/notify?from=smoke&slot=repo&text=${encodeURIComponent('tests pass, open a PR?')}`)
    ok(await frameMatches(f => f.includes('^ repos')), 'a new halo item points an arrow at its icon', JSON.stringify(frame()))
    const HA = haloAnchors()
    await look(HA.repo)
    ok(await frameMatches(f => f.includes('repos · smoke')), 'looking at the repo icon opens its card', JSON.stringify(frame()))
    ok(await frameMatches(f => f.includes('tests pass, open a PR?')), 'the card shows the item (no Claude key in smoke)')
    ok(await until(() => icons.at(-1) === 'repo'), 'the open card asks the glasses for its corner icon', JSON.stringify(icons))
    await shot('halo-card')
    tap('click', 'unknown')
    ok(await frameMatches(f => f.includes('Nothing waiting.')), 'a tap acts on the card')
    ok(await until(() => cards.at(-1) === true), 'the phone hears a card is open', JSON.stringify(cards))
    tap('double', 'unknown')
    ok(await frameMatches(f => !f.includes('Nothing waiting.')), 'double-tap closes the card while still looking at it')
    ok(await until(() => cards.at(-1) === false), 'and the phone hears it closed', JSON.stringify(cards))
    await mouse(W / 2, H / 2)
    ok(await frameMatches(f => !f.includes('Nothing waiting.') && !f.includes('^ repos'), 3000), 'looking away closes the card; no arrow once handled')
    ok(await until(() => icons.at(-1) === null), 'closing the card clears the corner icon', JSON.stringify(icons))

    // The phone page's Halo controls (src/shared/controls.ts): values arrive,
    // a change from the phone reaches the tracker's settings, anything off the
    // list is refused, and Arrange works from the phone.
    ok(await until(() => controls.at(-1)?.mode === 'halo'), 'the phone gets the Halo controls', JSON.stringify(controls.at(-1)))
    const phone = msg => gl.send(JSON.stringify(msg))
    phone({ t: 'setControl', key: 'haloBoxDeg', value: 5.3 })
    ok(await until(async () => (await settings()).haloBoxDeg === 5.2), 'a phone setting reaches the tracker (snapped to its step)')
    ok(await until(() => controls.at(-1)?.values.haloBoxDeg === 5.2), 'and comes back to the phone')
    phone({ t: 'setControl', key: 'haloBoxDeg', value: 4.2 })
    phone({ t: 'setControl', key: 'sim', value: false })
    await wait(400)
    ok((await settings()).sim === true, 'the phone cannot change settings off its list')
    phone({ t: 'controlAction', action: 'arrange' })
    ok(await until(() => controls.at(-1)?.arranging === true), 'Arrange from the phone starts arranging')
    phone({ t: 'controlAction', action: 'arrange' })
    ok(await until(() => controls.at(-1)?.arranging === false), 'and finishes it')

    // Hidden page (another tab in front): requestAnimationFrame stops, and the
    // camera-frame pump has to keep the glasses fed. The test pattern's counter
    // changes the frame at 10 Hz, so frames keep arriving only if ticks run.
    await mode(1)
    // Sim off, so the hidden ticks run MediaPipe on the camera's VideoFrames
    // (the fake camera has no face; a throw would stop the pump and the frames).
    await key('m', 'KeyM')
    ok(await until(async () => (await settings()).sim === false), 'sim off for the hidden-page check')
    await wait(600)
    const tab = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json()
    await fetch(`http://127.0.0.1:${debugPort}/json/activate/${tab.id}`)
    const hidden = await until(async () => (await js('document.visibilityState')) === 'hidden', 3000)
    ok(hidden, 'tracker page is hidden behind another tab', await js('document.visibilityState'))
    const n0 = frames.length
    await wait(2000)
    ok(frames.length - n0 >= 8, 'frames keep reaching the glasses while the page is hidden', `${frames.length - n0} in 2 s`)
    await fetch(`http://127.0.0.1:${debugPort}/json/activate/${target.id}`)
    await fetch(`http://127.0.0.1:${debugPort}/json/close/${tab.id}`)
    ok(await until(async () => (await js('document.visibilityState')) === 'visible', 3000), 'visible again after switching back')
    const log = await js(`document.getElementById('log')?.textContent ?? ''`)
    ok(/frames tracked while hidden/.test(log) && !/background tracking stopped/.test(log), 'the pump ran and stopped cleanly', (log.match(/[^\n]*(hidden|background)[^\n]*/g) ?? []).join(' | '))
    await key('m', 'KeyM')

    // Preview (?preview) at a 1366x768 laptop's viewport: the mouse can reach
    // the icons above the laptop (Jeff, Nov 28: it couldn't look above the screen).
    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 657, deviceScaleFactor: 1, mobile: false, screenWidth: 1366, screenHeight: 768, positionX: 0, positionY: 0 })
    await send('Page.navigate', { url: `${BASE}/tracker.html?preview` })
    await until(async () => !!(await js(`window.haloPreview?.at('spark')`)), 8000)
    const left = await js(`window.haloPreview.at('chat')`), right = await js(`window.haloPreview.at('web')`)
    const home = [Math.round((left.x + right.x) / 2), Math.round(left.y)] // the middle of the laptop screen
    await wait(2500) // the launch splash covers the icons
    for (const id of ['spark', 'repo', 'events', 'chat', 'web']) {
      await mouse(home[0] + 3, home[1]); await mouse(...home)
      await until(async () => (await js(`window.haloPreview.focused()`)) === null, 3000)
      const at = await js(`window.haloPreview.at('${id}')`)
      const inView = at && at.x > 0 && at.x < 1366 && at.y > 40 && at.y < 657
      await mouse(Math.round(at?.x ?? 0) + 3, Math.round(at?.y ?? 0) + 3)
      await mouse(Math.round(at?.x ?? 0), Math.round(at?.y ?? 0))
      ok(inView && await until(async () => (await js(`window.haloPreview.focused()`)) === id, 3000), `preview: the mouse can open ${id}`, JSON.stringify(at))
    }
    await shot('preview-1366')
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false, screenWidth: W, screenHeight: H, positionX: 0, positionY: 0 })

    ok(exceptions.length === 0, 'no uncaught exceptions in the page', exceptions.slice(0, 3).join(' | '))
    gl.close(); cdp.close()
  } finally {
    chrome.kill()
    await wait(300)
    try { rmSync(profile, { recursive: true, force: true }) } catch { /* Chrome may still hold files */ }
  }
}

try {
  await relayChecks()
  const chromePath = findChrome()
  if (!chromePath) console.log('\n(no Chrome/Edge found: browser checks skipped; set CHROME_PATH)')
  else {
    const outDir = join(tmpdir(), 'spatialg2-smoke')
    mkdirSync(outDir, { recursive: true })
    await browserChecks(chromePath, outDir)
    console.log(`\nscreenshots: ${outDir}`)
  }
} finally {
  await server.close()
}
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED')
process.exit(fails ? 1 : 0)
