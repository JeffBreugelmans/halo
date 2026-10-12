/**
 * Relay client used by both pages. Connects back to whatever host served the
 * page — on the phone that is already the laptop's dev server (the Even App
 * loaded the page from it via the QR), so no address needs configuring.
 * Reconnects forever; the relay is just a dev-server middleware.
 */
import { RELAY_PATH, type FromRelay, type Role } from './protocol'

export type LinkState = 'connecting' | 'open' | 'closed'

export class RelayLink<In, Out> {
  state: LinkState = 'connecting'
  peers: FromRelay = { t: 'peers', tracker: 0, glasses: 0 }
  private ws: WebSocket | null = null

  constructor(
    private role: Role,
    private onMessage: (msg: In) => void,
    private onState: (state: LinkState) => void = () => {},
  ) {
    this.connect()
  }

  private connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${proto}://${location.host}${RELAY_PATH}?role=${this.role}`)
    this.ws = ws
    this.set('connecting')
    ws.onopen = () => this.set('open')
    ws.onclose = () => {
      this.set('closed')
      setTimeout(() => this.connect(), 1000)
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

  send(msg: Out): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false
    this.ws.send(JSON.stringify(msg))
    return true
  }
}
