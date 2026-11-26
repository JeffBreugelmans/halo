/**
 * WebSocket relay between the tracker (laptop browser) and the glasses page
 * (Even App WebView on the phone), mounted on the Vite dev server at /relay.
 *
 * Deliberately dumb: every message from a tracker goes to every glasses
 * client and vice versa, and the relay announces peer counts. Vite's own HMR
 * socket shares the HTTP server; it only claims upgrades carrying its
 * `vite-hmr` subprotocol, so the two coexist.
 *
 * Also hosts POST/GET /notify, which hands a notification to every tracker
 * (shown in the glasses' inbox panel). Anything that can reach the dev server
 * can post: fine for a demo on a home LAN, not something to expose further.
 */
import type { IncomingMessage, Server as HttpServer, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { WebSocketServer, WebSocket } from 'ws'
import { HALO_ASK_PATH, HALO_ASSIST_PATH, HALO_ITEMS_PATH, HALO_OUTCOME_PATH, HALO_STT_PATH, NOTIFY_PATH, RELAY_PATH, type Notify, type Role } from '../src/shared/protocol.ts'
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
import { SLOTS } from '../src/tracker/haloSources.ts'

export interface Relay {
  wss: WebSocketServer
  /** Send a message to every client with this role; returns how many got it. */
  sendTo(role: Role, msg: unknown): number
  /** How many clients with this role are connected. */
  count(role: Role): number
}

const ROLES: readonly Role[] = ['tracker', 'glasses', 'viewer', 'source', 'pointer']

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

export function attachRelay(http: HttpServer, log: (msg: string) => void = () => {}): Relay {
  const wss = new WebSocketServer({ noServer: true })
  const roles = new Map<WebSocket, Role>()
  // The last frame a tracker or source sent, so a viewer that joins late (or
  // reloads) shows the HUD at once instead of waiting for the next change.
  let lastFrame: string | null = null

  const sendTo = (role: Role, msg: unknown) => {
    const text = JSON.stringify(msg)
    let n = 0
    for (const [ws, r] of roles) if (r === role && ws.readyState === WebSocket.OPEN) { ws.send(text); n++ }
    return n
  }

  const announce = () => {
    const n = (role: Role) => [...roles.values()].filter(r => r === role).length
    const msg = JSON.stringify({ t: 'peers', tracker: n('tracker'), glasses: n('glasses'), viewer: n('viewer'), pointer: n('pointer') })
    for (const ws of roles.keys()) if (ws.readyState === WebSocket.OPEN) ws.send(msg)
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
    wss.handleUpgrade(req, socket, head, ws => {
      roles.set(ws, from)
      log(`${from} connected from ${req.socket.remoteAddress}`)
      announce()
      if (from === 'viewer' && lastFrame) ws.send(lastFrame)
      ws.on('message', data => {
        const text = data.toString()
        if ((from === 'tracker' || from === 'source') && text.includes('"frame"')) {
          try { if ((JSON.parse(text) as { t?: unknown }).t === 'frame') lastFrame = text } catch { /* not JSON: still relayed */ }
        }
        // The gaze stream goes to the extension only, not over Wi-Fi to the phone.
        const gaze = from === 'tracker' && text.startsWith('{"t":"gaze"')
        for (const [peer, r] of roles) {
          if ((gaze ? r === 'pointer' : r !== 'pointer' && hears(from, r)) && peer.readyState === WebSocket.OPEN) peer.send(text)
        }
      })
      ws.on('close', () => {
        roles.delete(ws)
        log(`${role} disconnected`)
        announce()
      })
    })
  })
  const count = (role: Role) => [...roles.values()].filter(r => r === role).length
  return { wss, sendTo, count }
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
function mount(m: { use(path: string, fn: (req: IncomingMessage, res: ServerResponse) => void): void }, relay: Relay, log: (msg: string) => void) {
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
