/**
 * Who may call what on the dev server.
 *
 *   laptop only   /halo/assist (spends the Claude key), /halo/outcome (answers
 *                 Claude Code), /halo/items, /halo/link, /halo/grab/*: loopback,
 *                 no proxy headers, and an Origin that is this server, the Halo
 *                 web page (HALO_WEB_ORIGINS) or a browser extension. A web page
 *                 Jeff happens to have open is also on loopback, so the Origin
 *                 check is what stops it from posting there.
 *   LAN           /halo/ask, /halo/stt, /notify, /halo/activity, /imu/*: the
 *                 laptop, the LAN and Tailscale, never through a tunnel.
 *   anyone        the relay (pairing decides what a visitor hears) and the pages.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { reqKind } from './pairing.ts'

/** Where the hosted Halo page lives; it may call this server from the laptop's browser. */
export const DEFAULT_WEB_ORIGINS = ['https://jeffxr.com', 'https://www.jeffxr.com', 'https://jeffxr.pages.dev']

export function webOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const v = env.HALO_WEB_ORIGINS
  if (v === undefined) return DEFAULT_WEB_ORIGINS
  return v.split(',').map(s => s.trim().replace(/\/+$/, '')).filter(s => /^https?:\/\/[^/]+$/.test(s))
}

/** No Origin (curl, the hook, tests), this server's own pages, the hosted page, or a browser extension. */
export function originOk(origin: string | undefined, host: string | undefined, origins: string[] = webOrigins()): boolean {
  if (!origin) return true
  if (/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return true
  if (origins.includes(origin)) return true
  try { return new URL(origin).host === host } catch { return false }
}

/** The laptop itself, from a page or tool allowed to speak for Jeff. */
export const fromLaptop = (req: IncomingMessage) => reqKind(req) === 'laptop' && originOk(req.headers?.origin, req.headers?.host)

const GUARDED = /^\/(halo|notify|imu)(\/|$|\?)/

/**
 * Connect middleware in front of every handler: refuses /halo, /notify and
 * /imu from the internet (a tunnel included), and lets the hosted Halo page
 * call this server cross-origin (CORS, including Chrome's local network
 * preflight).
 */
export function accessMiddleware(origins: () => string[] = () => webOrigins()) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!GUARDED.test(req.url ?? '')) return next()
    if (reqKind(req) === 'public') {
      res.statusCode = 403
      res.setHeader('Content-Type', 'application/json')
      return res.end(JSON.stringify({ error: 'not over the internet: pair through the relay instead' }))
    }
    const o = req.headers.origin
    if (o && origins().includes(o)) {
      res.setHeader('Access-Control-Allow-Origin', o)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Private-Network', 'true')
      if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end() }
    }
    next()
  }
}
