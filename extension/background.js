// Halo look and grab: the extension's service worker.
//
// It holds one WebSocket to the Halo dev server's relay as role "pointer",
// which hears only the tracker's gaze messages, and passes each one to the
// tab in front. When the hold ends, the tab tells it which image was under
// the dot; this worker fetches the image's bytes (the extension can read
// images from any site) and posts them to the server, which waits for Jeff's
// spoken destination and his nod before anything is saved or sent.
//
// Messages are JSON, see src/shared/protocol.ts (Gaze) and server/grab.ts.

const DEFAULT_SERVER = 'http://localhost:4173'
let server = DEFAULT_SERVER
let ws = null
let state = 'connecting'
let retry = 1000
/** The tab that gets this hold's gaze, so it is looked up once per hold. */
let hold = { seq: -1, tab: null }

async function loadServer() {
  const { server: s } = await chrome.storage.local.get('server')
  server = (s || DEFAULT_SERVER).replace(/\/+$/, '')
}

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return
  const url = `${server.replace(/^http/, 'ws')}/relay?role=pointer`
  state = 'connecting'
  try { ws = new WebSocket(url) } catch { schedule(); return }
  ws.onopen = () => { state = 'connected'; retry = 1000 }
  ws.onclose = () => { state = 'disconnected'; ws = null; schedule() }
  ws.onerror = () => {}
  ws.onmessage = e => {
    let m
    try { m = JSON.parse(e.data) } catch { return }
    if (m.t === 'gaze') void toTab(m)
  }
}

function schedule() {
  setTimeout(connect, retry)
  retry = Math.min(retry * 2, 15000)
}

async function toTab(m) {
  if (hold.seq !== m.seq) {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    hold = { seq: m.seq, tab: tab?.id ?? null }
  }
  if (hold.tab === null) return
  try {
    await chrome.tabs.sendMessage(hold.tab, m)
  } catch {
    // A tab opened before the extension was loaded has no content script yet.
    try {
      await chrome.scripting.executeScript({ target: { tabId: hold.tab }, files: ['content.js'] })
      await chrome.tabs.sendMessage(hold.tab, m)
    } catch { /* chrome:// pages and the Web Store can't be scripted */ }
  }
}

function base64(buf) {
  const bytes = new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

async function postPick(p) {
  const body = { seq: p.seq, page: p.page, title: p.title, alt: p.alt, w: p.w, h: p.h }
  if (p.none) Object.assign(body, { none: true })
  else if (p.src.startsWith('data:')) body.src = p.src
  else {
    body.src = p.src
    try {
      const res = await fetch(p.src, { credentials: 'include' })
      const mime = (res.headers.get('content-type') || '').split(';')[0].trim()
      if (res.ok && mime.startsWith('image/')) Object.assign(body, { data: base64(await res.arrayBuffer()), mime })
    } catch { /* the server tries the address itself */ }
  }
  const res = await fetch(`${server}/halo/grab/pick`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return res.json().catch(() => ({ error: `server ${res.status}` }))
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type === 'pick') { postPick(msg.pick).then(reply, e => reply({ error: String(e) })); return true }
  if (msg?.type === 'status') { reply({ state, server }); return false }
  if (msg?.type === 'server') {
    chrome.storage.local.set({ server: msg.server }).then(async () => { await loadServer(); ws?.close(); connect(); reply({ ok: true }) })
    return true
  }
  return false
})

// The worker can be stopped while idle; an alarm brings the connection back.
chrome.alarms.create('halo-keepalive', { periodInMinutes: 0.5 })
chrome.alarms.onAlarm.addListener(() => connect())
loadServer().then(connect)
