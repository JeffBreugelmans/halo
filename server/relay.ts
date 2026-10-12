/**
 * WebSocket relay between the tracker (laptop browser) and the glasses page
 * (Even App WebView on the phone), mounted on the Vite dev server at /relay.
 *
 * Deliberately dumb: every message from a tracker goes to every glasses
 * client and vice versa, and the relay announces peer counts. Vite's own HMR
 * socket shares the HTTP server; it only claims upgrades carrying its
 * `vite-hmr` subprotocol, so the two coexist.
 */
import type { Server as HttpServer } from 'node:http'
import type { Plugin } from 'vite'
import { WebSocketServer, WebSocket } from 'ws'
import { RELAY_PATH, type Role } from '../src/shared/protocol.ts'

export function attachRelay(http: HttpServer, log: (msg: string) => void = () => {}): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true })
  const roles = new Map<WebSocket, Role>()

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
  return wss
}

export function relayPlugin(): Plugin {
  const log = (msg: string) => console.log(`  [relay] ${msg}`)
  return {
    name: 'spatialg2-relay',
    configureServer(server) {
      if (server.httpServer) attachRelay(server.httpServer as HttpServer, log)
    },
    configurePreviewServer(server) {
      attachRelay(server.httpServer as HttpServer, log)
    },
  }
}
