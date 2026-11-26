import { describe, expect, it } from 'vitest'
import { relayUrl } from './link'

describe('relay address', () => {
  const here = { protocol: 'http:', host: '192.168.1.20:4173' }
  it('uses the page host when served by the laptop (QR sideload)', () => {
    expect(relayUrl('', 'glasses', here)).toBe('ws://192.168.1.20:4173/relay?role=glasses')
    expect(relayUrl('', 'tracker', { protocol: 'https:', host: 'laptop.ts.net' })).toBe('wss://laptop.ts.net/relay?role=tracker')
  })
  it('uses the configured laptop in the packaged app', () => {
    expect(relayUrl('http://100.64.0.10:4173', 'glasses', { protocol: 'file:', host: '' })).toBe('ws://100.64.0.10:4173/relay?role=glasses')
    expect(relayUrl('https://laptop.ts.net', 'glasses', here)).toBe('wss://laptop.ts.net/relay?role=glasses')
  })
  it('carries the pairing token, and nothing when there is none', () => {
    const tok = 'a'.repeat(43)
    expect(relayUrl('', 'tracker', here, tok)).toBe(`ws://192.168.1.20:4173/relay?role=tracker&session=${tok}`)
    expect(relayUrl('', 'tracker', here, null)).toBe('ws://192.168.1.20:4173/relay?role=tracker')
  })
})
