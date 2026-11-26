/**
 * Relay client used by both pages. Connects back to whatever host served the
 * page — on the phone that is already the laptop's dev server (the Even App
 * loaded the page from it via the QR), so no address needs configuring.
 * A packaged glasses app (.ehpk) is not served by the laptop, so it passes the
 * laptop's address as `server` (http://host:port). Reconnects forever; the
 * relay is just a dev-server middleware.
 */
import { RELAY_PATH, type FromRelay, type Role } from './protocol'

export type LinkState = 'connecting' | 'open' | 'closed'

/** ws(s)://<server or this page's host>/relay?role=…[&session=<pairing token>] */
export function relayUrl(server: string, role: Role, here: { protocol: string; host: string } = location, session?: string | null): string {
  const u = server ? new URL(server) : null
  const secure = (u ? u.protocol : here.protocol) === 'https:'
  return `${secure ? 'wss' : 'ws'}://${u ? u.host : here.host}${RELAY_PATH}?role=${role}${session ? `&session=${encodeURIComponent(session)}` : ''}`
}

/**
 * The pairing token for one relay, kept in localStorage per relay address, so
 * a page paired with Jeff's laptop stays paired across reloads until Unpair.
 */
export const sessionStore = (server: string) => {
  const key = `spatialg2.session:${server || location.host}`
  return {
    get: (): string | null => { try { return localStorage.getItem(key) } catch { return null } },
    set: (t: string | null) => { try { t ? localStorage.setItem(key, t) : localStorage.removeItem(key) } catch { /* private mode */ } },
  }
}

export class RelayLink<In, Out> {
  state: LinkState = 'connecting'
  peers: FromRelay = { t: 'peers', tracker: 0, glasses: 0 }
  private ws: WebSocket | null = null

  constructor(
    private role: Role,
    private onMessage: (msg: In) => void,
    private onState: (state: LinkState) => void = () => {},
    /** '' = this page's host; null = never connect (the tracker's preview mode). */
    private server: string | null = '',
    /** The pairing token to connect with, read on every (re)connect. */
    private session: () => string | null = () => null,
  ) {
    this.connect()
  }

  private connect() {
    if (this.server === null) { this.set('closed'); return }
    const ws = new WebSocket(relayUrl(this.server, this.role, location, this.session()))
    this.ws = ws
    this.set('connecting')
    ws.onopen = () => this.set('open')
    ws.onclose = () => {
      if (this.ws !== ws) return
      this.set('closed')
      setTimeout(() => { if (this.ws === ws) this.connect() }, 1000)
    }
    ws.onmessage = ev => {
      let msg: unknown
      try { msg = JSON.parse(String(ev.data)) } catch { return }
      if ((msg as FromRelay).t === 'peers') {
        this.peers = msg as FromRelay
        this.onState(this.state)
        return
      }
      this.onMessage(msg as In)
    }
  }

  private set(s: LinkState) {
    this.state = s
    this.onState(s)
  }

  /** Connect again now, e.g. with a new pairing token. */
  reconnect() {
    const old = this.ws
    this.ws = null
    old?.close()
    this.connect()
  }

  send(msg: Out): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false
    this.ws.send(JSON.stringify(msg))
    return true
  }
}
