import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { attachRelay, notifyHandler } from './relay'

let http: Server | null = null
afterEach(() => new Promise<void>(r => (http ? http.close(() => r()) : r())))

function connect(port: number, role: string): Promise<{ ws: WebSocket; inbox: unknown[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/relay?role=${role}`)
    const inbox: unknown[] = []
    ws.on('message', d => inbox.push(JSON.parse(d.toString())))
    ws.on('open', () => resolve({ ws, inbox }))
    ws.on('error', reject)
  })
}

const until = async (cond: () => boolean) => {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise(r => setTimeout(r, 10))
}

describe('relay', () => {
  it('forwards between roles, not within, and announces peers', async () => {
    http = createServer()
    attachRelay(http)
    await new Promise<void>(r => http!.listen(0, '127.0.0.1', r))
    const port = (http.address() as AddressInfo).port

    const tracker = await connect(port, 'tracker')
    const glasses = await connect(port, 'glasses')
    await until(() => tracker.inbox.some(m => (m as { glasses?: number }).glasses === 1))
    expect(tracker.inbox).toContainEqual({ t: 'peers', tracker: 1, glasses: 1, viewer: 0 })

    tracker.ws.send(JSON.stringify({ t: 'frame', seq: 1, text: 'hi' }))
    glasses.ws.send(JSON.stringify({ t: 'input', kind: 'click' }))
    await until(() => glasses.inbox.some(m => (m as { t: string }).t === 'frame') && tracker.inbox.some(m => (m as { t: string }).t === 'input'))

    expect(glasses.inbox).toContainEqual({ t: 'frame', seq: 1, text: 'hi' })
    expect(tracker.inbox).toContainEqual({ t: 'input', kind: 'click' })
    // Nobody hears their own messages.
    expect(tracker.inbox).not.toContainEqual({ t: 'frame', seq: 1, text: 'hi' })

    tracker.ws.close(); glasses.ws.close()
  })

  it('a viewer hears both ends and the last frame, a source reaches only viewers', async () => {
    http = createServer()
    attachRelay(http)
    await new Promise<void>(r => http!.listen(0, '127.0.0.1', r))
    const port = (http.address() as AddressInfo).port
    const tracker = await connect(port, 'tracker')
    const glasses = await connect(port, 'glasses')
    tracker.ws.send(JSON.stringify({ t: 'frame', seq: 1, text: 'early' }))
    tracker.ws.send(JSON.stringify({ t: 'ping', id: 1, sentAt: 0 }))
    await until(() => glasses.inbox.some(m => (m as { t: string }).t === 'ping'))

    // Joins late: gets the last frame straight away, not the ping.
    const viewer = await connect(port, 'viewer')
    await until(() => viewer.inbox.some(m => (m as { t: string }).t === 'frame'))
    expect(viewer.inbox).toContainEqual({ t: 'frame', seq: 1, text: 'early' })
    expect(viewer.inbox).not.toContainEqual({ t: 'ping', id: 1, sentAt: 0 })
    await until(() => tracker.inbox.some(m => (m as { viewer?: number }).viewer === 1))
    expect(tracker.inbox).toContainEqual({ t: 'peers', tracker: 1, glasses: 1, viewer: 1 })

    glasses.ws.send(JSON.stringify({ t: 'shown', seq: 1, ok: true, pushMs: 9, fps: 6 }))
    viewer.ws.send(JSON.stringify({ t: 'input', kind: 'click' }))
    const source = await connect(port, 'source')
    source.ws.send(JSON.stringify({ t: 'frame', seq: 7, text: 'other app' }))
    await until(() => viewer.inbox.some(m => (m as { seq?: number }).seq === 7))
    expect(viewer.inbox).toContainEqual({ t: 'shown', seq: 1, ok: true, pushMs: 9, fps: 6 })
    expect(viewer.inbox).toContainEqual({ t: 'frame', seq: 7, text: 'other app' })
    // The viewer is never heard, and a source never reaches this app's glasses or tracker.
    await new Promise(r => setTimeout(r, 50))
    expect(tracker.inbox).not.toContainEqual({ t: 'input', kind: 'click' })
    expect(glasses.inbox).not.toContainEqual({ t: 'frame', seq: 7, text: 'other app' })
    expect(tracker.inbox).not.toContainEqual({ t: 'frame', seq: 7, text: 'other app' })

    tracker.ws.close(); glasses.ws.close(); viewer.ws.close(); source.ws.close()
  })

  it('rejects unknown roles', async () => {
    http = createServer()
    attachRelay(http)
    await new Promise<void>(r => http!.listen(0, '127.0.0.1', r))
    const port = (http.address() as AddressInfo).port
    await expect(connect(port, 'nobody')).rejects.toBeDefined()
  })

  it('/notify delivers GET, plain-text POST and JSON POST to trackers only', async () => {
    http = createServer()
    const relay = attachRelay(http)
    const notify = notifyHandler(relay)
    http.on('request', (req, res) => {
      if (req.url?.startsWith('/notify')) notify(req, res)
      else { res.statusCode = 404; res.end() }
    })
    await new Promise<void>(r => http!.listen(0, '127.0.0.1', r))
    const port = (http.address() as AddressInfo).port
    const tracker = await connect(port, 'tracker')
    const glasses = await connect(port, 'glasses')
    const base = `http://127.0.0.1:${port}/notify`

    const a = await fetch(`${base}?text=hello&from=me`).then(r => r.json())
    expect(a).toEqual({ delivered: 1 })
    await fetch(`${base}?from=CI`, { method: 'POST', body: 'build passed' })
    await fetch(base, { method: 'POST', body: JSON.stringify({ from: 'bot', text: 'json works' }) })
    expect((await fetch(`${base}?from=x`)).status).toBe(400)

    const notes = () => tracker.inbox.filter(m => (m as { t: string }).t === 'notify')
    await until(() => notes().length === 3)
    expect(notes()).toEqual([
      { t: 'notify', from: 'me', text: 'hello' },
      { t: 'notify', from: 'CI', text: 'build passed' },
      { t: 'notify', from: 'bot', text: 'json works' },
    ])
    expect(glasses.inbox.some(m => (m as { t: string }).t === 'notify')).toBe(false)
    tracker.ws.close(); glasses.ws.close()
  })
})
