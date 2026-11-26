/**
 * WebSocket relay between the tracker (laptop browser) and the glasses page
 * (Even App WebView on the phone), mounted on the Vite dev server at /relay.
 *
 * Still simple: a message from a tracker goes to the glasses in the same
 * session and vice versa, and the relay announces peer counts per session.
 * Sessions come from pairing (server/pairing.ts): the laptop, the LAN and
 * Tailscale share `home` with no code, as before; anything else pairs with a
 * code the glasses show. Vite's own HMR socket shares the HTTP server; it only
 * claims upgrades carrying its `vite-hmr` subprotocol, so the two coexist.
 *
 * Also hosts POST/GET /notify, which hands a notification to the laptop's
 * trackers (shown in the glasses' inbox panel). Everything under /halo,
 * /notify and /imu answers the laptop, the LAN and Tailscale only: through a
 * tunnel or from the internet only the relay itself (and pairing) works.
 */
import type { IncomingMessage, Server as HttpServer, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { WebSocketServer, WebSocket } from 'ws'
import { HALO_ASK_PATH, HALO_ASSIST_PATH, HALO_ITEMS_PATH, HALO_OUTCOME_PATH, HALO_STT_PATH, NOTIFY_PATH, RELAY_PATH, type Notify, type PairCode, type PairRequest, type PairState, type Role } from '../src/shared/protocol.ts'
import { assistHandler, sttHandler } from './halo.ts'
import { HaloHub, askHandler, hookFileHandler, itemsHandler, outcomeHandler, takeHandler } from './hub.ts'
import { HALO_ACTIVITY_PATH, HALO_HOOK_PATH, HALO_LINK_PATH, HALO_TAKE_PATH, IMU_RECORDING_PATH } from '../src/shared/protocol.ts'
import { imuRecordingHandler } from './imuLog.ts'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { discordRunning, startDiscord } from './discord.ts'
import { Links, activityHandler, linkHandler } from './link.ts'
import { startTelegram, telegramRunning } from './telegram.ts'
import { GRAB_DO_PATH, GRAB_PICK_PATH, GRAB_PLAN_PATH, Grabber, grabEnv, grabHandlers } from './grab.ts'
import { accessMiddleware } from './access.ts'
import { SLOTS } from '../src/tracker/haloSources.ts'
import { HOME, Pairing, addrKind, autoHome, clientAddr, isToken, pairingMode, type AddrKind, type PairingMode } from './pairing.ts'

export interface Relay {
  wss: WebSocketServer
  /**
   * Send a server message (a live item, a link, a take) to every client with
   * this role that may have it: a tracker on the laptop itself, or one in the
   * home session. Paired visitors never get them. Returns how many got it.
   */
  sendTo(role: Role, msg: unknown): number
  /** How many clients with this role would get sendTo. */
  count(role: Role): number
  pairing: Pairing
  mode: PairingMode
}

const ROLES: readonly Role[] = ['tracker', 'glasses', 'viewer', 'source', 'pointer']
/** Roles that tag along with the laptop's own tracker instead of pairing themselves. */
const FOLLOWERS: readonly Role[] = ['viewer', 'source', 'pointer']

/**
 * Who hears a message from `from`. Tracker and glasses talk to each other as
 * before. A viewer (capture.html) listens to both and is never heard. A source
 * is any other app's frame tap (src/capture/tap.ts): only viewers hear it.
 */
export function hears(from: Role, to: Role): boolean {
  // The Chrome extension (look and grab) only hears the tracker, and only its gaze.
  if (to === 'pointer') return from === 'tracker'
  if (from === 'pointer') return false
  if (to === 'viewer') return from !== 'viewer'
  if (from === 'viewer' || from === 'source') return false
  return to !== 'source' && to !== from
}

interface Client {
  ws: WebSocket
  role: Role
  kind: AddrKind
  addr: string
  /** HOME, a pairing token, or null (lobby: hears nothing). */
  session: string | null
  /** A viewer, source or pointer on the laptop without a token: in whatever session the laptop's tracker is. */
  follow: boolean
  codeTimer?: ReturnType<typeof setTimeout>
}

export function attachRelay(http: HttpServer, log: (msg: string) => void = () => {}, opts: { mode?: PairingMode; pairing?: Pairing } = {}): Relay {
  const mode = opts.mode ?? pairingMode(process.env.HALO_PAIRING)
  const pairing = opts.pairing ?? new Pairing()
  const wss = new WebSocketServer({ noServer: true })
  const clients = new Map<WebSocket, Client>()
  // The last frame each session's tracker or source sent, so a viewer that
  // joins late (or reloads) shows the HUD at once.
  const lastFrame = new Map<string, string>()
  /** The session of the tracker on this laptop that connected or paired last; followers join it. */
  let laptopSession: string | null = mode === 'auto' ? HOME : null

  const sessionOf = (c: Client) => (c.follow ? laptopSession : c.session)
  /** May get what the server pushes: Telegram, Discord, Claude Code items. */
  const trusted = (c: Client) => c.kind === 'laptop' || c.session === HOME
  const send = (c: Client, msg: unknown) => { if (c.ws.readyState === WebSocket.OPEN) c.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)) }

  const sendTo = (role: Role, msg: unknown) => {
    const text = JSON.stringify(msg)
    let n = 0
    for (const c of clients.values()) if (c.role === role && trusted(c) && sessionOf(c) !== null && c.ws.readyState === WebSocket.OPEN) { c.ws.send(text); n++ }
    return n
  }
  const count = (role: Role) => [...clients.values()].filter(c => c.role === role && trusted(c) && sessionOf(c) !== null).length

  const announce = () => {
    for (const c of clients.values()) {
      const s = sessionOf(c)
      const n = (role: Role) => (s === null ? (c.role === role ? 1 : 0) : [...clients.values()].filter(d => d.role === role && sessionOf(d) === s).length)
      send(c, { t: 'peers', tracker: n('tracker'), glasses: n('glasses'), viewer: n('viewer'), pointer: n('pointer') })
    }
  }

  const state = (c: Client): PairState => ({ t: 'pairState', state: c.session === null && !c.follow ? 'unpaired' : c.session === HOME || (c.follow && laptopSession === HOME) ? 'home' : 'paired', mode })

  /** Unpaired glasses show a code; a new one replaces it when it runs out. */
  const offerCode = (c: Client) => {
    clearTimeout(c.codeTimer)
    if (c.role !== 'glasses' || c.session !== null) return
    const { code, expiresAt } = pairing.issue(c)
    send(c, { t: 'pairCode', code, expiresAt } satisfies PairCode)
    c.codeTimer = setTimeout(() => offerCode(c), Math.max(1000, expiresAt - Date.now()))
  }

  const join = (c: Client, session: string | null) => {
    c.session = session
    if (c.role === 'tracker' && c.kind === 'laptop' && session !== null) laptopSession = session
    send(c, state(c))
    offerCode(c)
  }

  const unpair = (token: string) => {
    pairing.revoke(token)
    if (laptopSession === token) laptopSession = mode === 'auto' ? HOME : null
    for (const c of clients.values()) {
      if (c.session !== token) continue
      send(c, { t: 'unpaired' })
      join(c, autoHome(mode, c.kind) ? HOME : null)
    }
    lastFrame.delete(token)
    log('pairing: unpaired')
    announce()
  }

  /** Pairing messages are the relay's own: answered here, never forwarded. */
  const control = (c: Client, text: string): boolean => {
    if (!text.startsWith('{"t":"pair') && !text.startsWith('{"t":"unpair')) return false
    let m: PairRequest
    try { m = JSON.parse(text) } catch { return false }
    if (m.t === 'unpair') {
      if (c.session && c.session !== HOME) unpair(c.session)
      else send(c, state(c))
      return true
    }
    if (m.t !== 'pair') return true // the relay's own messages (pairCode, paired…) never come from a client
    if (c.role !== 'tracker') { send(c, { t: 'pairError', error: 'enter the code on the laptop page' }); return true }
    const r = pairing.claim(m.code, c.addr)
    if (!r.ok) { log(`pairing: refused a code from ${c.addr} (${r.error})`); send(c, { t: 'pairError', error: r.error }); return true }
    const glasses = [...clients.values()].find(g => g === r.holder)
    if (!glasses) { send(c, { t: 'pairError', error: 'those glasses went offline, try again' }); return true }
    if (c.session && c.session !== HOME) unpair(c.session)
    for (const x of [glasses, c]) { send(x, { t: 'paired', token: r.token }); clearTimeout(x.codeTimer); join(x, r.token) }
    log(`pairing: paired a tracker (${c.addr}) with glasses (${glasses.addr})`)
    announce()
    return true
  }

  http.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://relay')
    if (url.pathname !== RELAY_PATH) return
    const role = url.searchParams.get('role')
    if (!ROLES.includes(role as Role)) {
      socket.destroy()
      return
    }
    const from = role as Role
    const kind = addrKind(req.socket.remoteAddress, req.headers)
    const token = url.searchParams.get('session')
    wss.handleUpgrade(req, socket, head, ws => {
      const c: Client = { ws, role: from, kind, addr: clientAddr(req.socket.remoteAddress, req.headers), session: null, follow: false }
      clients.set(ws, c)
      log(`${from} connected from ${c.addr}${kind === 'public' ? ' (through a proxy or the internet)' : ''}`)
      if (isToken(token) && !pairing.revoked(token)) join(c, token)
      else {
        if (isToken(token)) send(c, { t: 'unpaired' })
        c.follow = FOLLOWERS.includes(from) && kind === 'laptop'
        join(c, c.follow ? null : autoHome(mode, kind) ? HOME : null)
      }
      announce()
      const s = sessionOf(c)
      const cached = s !== null ? lastFrame.get(s) : undefined
      if (from === 'viewer' && cached) ws.send(cached)
      ws.on('message', data => {
        const text = data.toString()
        if (control(c, text)) return
        const session = sessionOf(c)
        if (session === null) return
        if ((from === 'tracker' || from === 'source') && text.includes('"frame"')) {
          try { if ((JSON.parse(text) as { t?: unknown }).t === 'frame') lastFrame.set(session, text) } catch { /* not JSON: still relayed */ }
        }
        // The gaze stream goes to the extension only, not over Wi-Fi to the phone.
        const gaze = from === 'tracker' && text.startsWith('{"t":"gaze"')
        for (const d of clients.values()) {
          if (d === c || sessionOf(d) !== session) continue
          if ((gaze ? d.role === 'pointer' : d.role !== 'pointer' && hears(from, d.role)) && d.ws.readyState === WebSocket.OPEN) d.ws.send(text)
        }
      })
      ws.on('close', () => {
        clearTimeout(c.codeTimer)
        pairing.release(c)
        clients.delete(ws)
        log(`${role} disconnected`)
        announce()
      })
    })
  })
  return { wss, sendTo, count, pairing, mode }
}

const MAX_TEXT = 300

/**
 * /notify handler. Accepts
 *   GET  /notify?text=hello&from=me
 *   POST /notify?from=CI   with a plain-text body
 *   POST /notify           with JSON {"from": "...", "text": "...", "slot": "..."}
 * and answers {"delivered": <number of trackers>}. With a slot (chat, web,
 * repo, spark, events) the item goes to that halo slot instead of the inbox,
 * which is how a real source plugs in, e.g. a Claude Code hook:
 *   curl -d "tests pass, open a PR?" "localhost:4173/notify?from=Claude%20Code&slot=repo"
 */
export function notifyHandler(relay: Relay) {
  return (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://relay')
    const reply = (code: number, body: unknown) => {
      res.statusCode = code
      res.setHeader('Content-Type', 'application/json')
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.end(JSON.stringify(body))
    }
    const deliver = (from: unknown, text: unknown, slot: unknown = url.searchParams.get('slot')) => {
      const t = String(text ?? '').trim().slice(0, MAX_TEXT)
      if (!t) return reply(400, { error: 'text is required' })
      const msg: Notify = { t: 'notify', from: String(from ?? 'notify').trim().slice(0, 40) || 'notify', text: t }
      const s = typeof slot === 'string' ? slot.trim().slice(0, 20) : ''
      if (s) msg.slot = s
      reply(200, { delivered: relay.sendTo('tracker', msg) })
    }
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      return reply(204, {})
    }
    if (req.method === 'GET') return deliver(url.searchParams.get('from'), url.searchParams.get('text'))
    if (req.method !== 'POST') return reply(405, { error: 'GET or POST' })
    let body = ''
    req.setEncoding('utf8')
    req.on('data', chunk => { if (body.length < 10_000) body += chunk })
    req.on('end', () => {
      const from = url.searchParams.get('from')
      if (body.trim().startsWith('{')) {
        try {
          const j = JSON.parse(body) as { from?: unknown; text?: unknown; slot?: unknown }
          return deliver(j.from ?? from, j.text, j.slot ?? url.searchParams.get('slot'))
        } catch {
          return reply(400, { error: 'bad JSON' })
        }
      }
      deliver(from, body || url.searchParams.get('text'))
    })
  }
}

/** This laptop's first LAN address, for commands the Spark has to run (the panel itself is on localhost). */
function lanIp(): string | undefined {
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) return a.address
  }
  return undefined
}

/** Everything the dev (and preview) server hosts next to the relay. */
type Mw = (req: IncomingMessage, res: ServerResponse, next: () => void) => void
function mount(m: { use(fn: Mw): void; use(path: string, fn: (req: IncomingMessage, res: ServerResponse) => void): void }, relay: Relay, log: (msg: string) => void) {
  m.use(accessMiddleware())
  log(`pairing: ${relay.mode === 'on' ? 'every client pairs with a code (HALO_PAIRING=on)' : 'the laptop, LAN and Tailscale need no code; anything else pairs'}`)
  const hub = new HaloHub(msg => relay.sendTo('tracker', msg), () => relay.count('tracker'), log)
  m.use(NOTIFY_PATH, notifyHandler(relay))
  m.use(HALO_ASSIST_PATH, assistHandler())
  m.use(HALO_STT_PATH, sttHandler())
  const links = new Links({ hub, push: msg => relay.sendTo('tracker', msg), telegram: telegramRunning, discord: discordRunning })
  const seen = (fn: (req: IncomingMessage, res: ServerResponse) => void) => (req: IncomingMessage, res: ServerResponse) => {
    links.sawHook(req.socket?.remoteAddress?.replace(/^::ffff:/, '') ?? 'the network')
    fn(req, res)
  }
  m.use(HALO_ASK_PATH, seen(askHandler(hub, SLOTS.map(s => s.id))))
  m.use(HALO_OUTCOME_PATH, outcomeHandler(hub))
  m.use(HALO_ITEMS_PATH, itemsHandler(hub))
  m.use(HALO_HOOK_PATH, seen(hookFileHandler()))
  m.use(HALO_LINK_PATH, linkHandler(links, SLOTS.map(s => s.id), lanIp))
  m.use(HALO_ACTIVITY_PATH, activityHandler(msg => relay.sendTo('tracker', msg)))
  m.use(IMU_RECORDING_PATH, imuRecordingHandler(join(process.cwd(), 'recordings'), log))
  m.use(HALO_TAKE_PATH, takeHandler(msg => relay.sendTo('tracker', msg)))
  const grab = grabHandlers(new Grabber(grabEnv(process.env, () => {
    const t = telegramRunning()
    return t?.owner ? (bytes, mime, name, caption) => t.sendImage(bytes, mime, name, caption) : null
  }, () => (telegramRunning() ? 'set TELEGRAM_OWNER_CHAT_ID' : 'set TELEGRAM_BOT_TOKEN'))), fetch)
  m.use(GRAB_PICK_PATH, grab.pick)
  m.use(GRAB_PLAN_PATH, grab.plan)
  m.use(GRAB_DO_PATH, grab.do)
  hub.markLive(process.env.HALO_LIVE_SLOTS, SLOTS.map(s => s.id))
  startDiscord(hub, process.env, log)
  startTelegram(hub, process.env, log)
}

export function relayPlugin(): Plugin {
  const log = (msg: string) => console.log(`  [relay] ${msg}`)
  return {
    name: 'spatialg2-relay',
    configureServer(server) {
      if (!server.httpServer) return
      mount(server.middlewares, attachRelay(server.httpServer as HttpServer, log), log)
    },
    configurePreviewServer(server) {
      mount(server.middlewares, attachRelay(server.httpServer as HttpServer, log), log)
    },
  }
}
