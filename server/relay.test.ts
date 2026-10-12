import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { attachRelay } from './relay'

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
    expect(tracker.inbox).toContainEqual({ t: 'peers', tracker: 1, glasses: 1 })

    tracker.ws.send(JSON.stringify({ t: 'frame', seq: 1, text: 'hi' }))
    glasses.ws.send(JSON.stringify({ t: 'input', kind: 'click' }))
    await until(() => glasses.inbox.some(m => (m as { t: string }).t === 'frame') && tracker.inbox.some(m => (m as { t: string }).t === 'input'))

    expect(glasses.inbox).toContainEqual({ t: 'frame', seq: 1, text: 'hi' })
    expect(tracker.inbox).toContainEqual({ t: 'input', kind: 'click' })
    // Nobody hears their own messages.
    expect(tracker.inbox).not.toContainEqual({ t: 'frame', seq: 1, text: 'hi' })

    tracker.ws.close(); glasses.ws.close()
  })

  it('rejects unknown roles', async () => {
    http = createServer()
    attachRelay(http)
    await new Promise<void>(r => http!.listen(0, '127.0.0.1', r))
    const port = (http.address() as AddressInfo).port
    await expect(connect(port, 'nobody')).rejects.toBeDefined()
  })
})
