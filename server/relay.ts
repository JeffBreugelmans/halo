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
import { NOTIFY_PATH, RELAY_PATH, type Notify, type Role } from '../src/shared/protocol.ts'

export interface Relay {
  wss: WebSocketServer
  /** Send a message to every client with this role; returns how many got it. */
  sendTo(role: Role, msg: unknown): number
}

export function attachRelay(http: HttpServer, log: (msg: string) => void = () => {}): Relay {
  const wss = new WebSocketServer({ noServer: true })
  const roles = new Map<WebSocket, Role>()

  const sendTo = (role: Role, msg: unknown) => {
    const text = JSON.stringify(msg)
    let n = 0
    for (const [ws, r] of roles) if (r === role && ws.readyState === WebSocket.OPEN) { ws.send(text); n++ }
    return n
  }

  const announce = () => {
    let tracker = 0, glasses = 0
    for (const r of roles.values()) r === 'tracker' ? tracker++ : glasses++
    const msg = JSON.stringify({ t: 'peers', tracker, glasses })
    for (const ws of roles.keys()) if (ws.readyState === WebSocket.OPEN) ws.send(msg)
  }

  http.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://relay')
    if (url.pathname !== RELAY_PATH) return
    const role = url.searchParams.get('role')
    if (role !== 'tracker' && role !== 'glasses') {
      socket.destroy()
      return
    }
    wss.handleUpgrade(req, socket, head, ws => {
      roles.set(ws, role)
      log(`${role} connected from ${req.socket.remoteAddress}`)
      announce()
      ws.on('message', data => {
        const text = data.toString()
        for (const [peer, r] of roles) {
          if (r !== role && peer.readyState === WebSocket.OPEN) peer.send(text)
        }
      })
      ws.on('close', () => {
        roles.delete(ws)
        log(`${role} disconnected`)
        announce()
      })
    })
  })
  return { wss, sendTo }
}

const MAX_TEXT = 300

/**
 * /notify handler. Accepts
 *   GET  /notify?text=hello&from=me
 *   POST /notify?from=CI   with a plain-text body
 *   POST /notify           with JSON {"from": "...", "text": "..."}
 * and answers {"delivered": <number of trackers>}.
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
    const deliver = (from: unknown, text: unknown) => {
      const t = String(text ?? '').trim().slice(0, MAX_TEXT)
      if (!t) return reply(400, { error: 'text is required' })
      const msg: Notify = { t: 'notify', from: String(from ?? 'notify').trim().slice(0, 40) || 'notify', text: t }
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
          const j = JSON.parse(body) as { from?: unknown; text?: unknown }
          return deliver(j.from ?? from, j.text)
        } catch {
          return reply(400, { error: 'bad JSON' })
        }
      }
      deliver(from, body || url.searchParams.get('text'))
    })
  }
}

export function relayPlugin(): Plugin {
  const log = (msg: string) => console.log(`  [relay] ${msg}`)
  return {
    name: 'spatialg2-relay',
    configureServer(server) {
      if (!server.httpServer) return
      const relay = attachRelay(server.httpServer as HttpServer, log)
      server.middlewares.use(NOTIFY_PATH, notifyHandler(relay))
    },
    configurePreviewServer(server) {
      const relay = attachRelay(server.httpServer as HttpServer, log)
      server.middlewares.use(NOTIFY_PATH, notifyHandler(relay))
    },
  }
}
