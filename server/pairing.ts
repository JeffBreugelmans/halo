/**
 * Pairing: which laptop page talks to which glasses.
 *
 * Before this, the relay put every tracker and every glasses client in one
 * room, which is fine on a home network and wrong for anything shared. Now
 * each client is in a session:
 *
 *   home     the laptop itself, and (in the default `auto` mode) anything on
 *            the LAN or Tailscale, exactly as before, with no code;
 *   <token>  a laptop and a pair of glasses that paired: the glasses show a
 *            6-character code, the laptop page enters it, and the relay hands
 *            both the same random token, which they keep and reconnect with;
 *   lobby    nobody yet (null): an unpaired client hears nothing.
 *
 * HALO_PAIRING=on makes every client pair, the laptop included (for filming
 * the pairing, or a relay others can reach). Only `home`, or a tracker on the
 * laptop itself, gets what the server pushes (Telegram, Discord, Claude Code
 * items), so glasses paired from elsewhere never see Jeff's messages.
 *
 * Pure apart from the clock and the random source, so tests drive it.
 */
import { randomBytes, randomInt } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

/** 32 symbols, none that read alike on a small display: no 0/O, 1/I. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const CODE_LEN = 6
export const CODE_TTL_MS = 10 * 60_000
/** Wrong codes from one address within the window before it is locked out. */
export const WRONG_PER_ADDR = 5
/** Wrong codes from everyone within the window before all pairing pauses. */
export const WRONG_GLOBAL = 50
export const WRONG_WINDOW_MS = 10 * 60_000

export type PairingMode = 'auto' | 'on'
export const pairingMode = (v: string | undefined): PairingMode => (v?.trim().toLowerCase() === 'on' ? 'on' : 'auto')

/** "k7q 4pm", "K7Q-4PM" → "K7Q4PM"; null when it can't be a code. */
export function normalizeCode(s: unknown): string | null {
  if (typeof s !== 'string') return null
  const c = s.toUpperCase().replace(/[\s\-·.]/g, '')
  if (c.length !== CODE_LEN) return null
  for (const ch of c) if (!CODE_ALPHABET.includes(ch)) return null
  return c
}

/** "K7Q4PM" → "K7Q 4PM", easier to read off the glasses. */
export const spacedCode = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`

/** A session token: 32 random bytes, base64url. Anything shorter is refused. */
export const isToken = (t: unknown): t is string => typeof t === 'string' && /^[A-Za-z0-9_-]{32,64}$/.test(t)
export const HOME = 'home'

/** Headers a tunnel or reverse proxy adds: the request did not come from this machine, whatever the socket says. */
const FORWARDED = ['forwarded', 'x-forwarded-for', 'x-real-ip', 'cf-connecting-ip', 'true-client-ip', 'fly-client-ip']

export type AddrKind = 'laptop' | 'private' | 'public'

/**
 * Where a request comes from. `laptop`: loopback with no proxy headers.
 * `private`: the LAN or Tailscale (RFC 1918, 100.64/10, fc00::/7, fe80::/10),
 * no proxy headers. Everything else, and anything through a tunnel, `public`.
 */
export function addrKind(ip: string | undefined, headers: IncomingMessage['headers'] | undefined = {}): AddrKind {
  if (headers && FORWARDED.some(h => headers[h] !== undefined)) return 'public'
  const a = (ip ?? '').replace(/^::ffff:/, '')
  if (a === '::1' || a.startsWith('127.')) return 'laptop'
  const m = /^(\d+)\.(\d+)\./.exec(a)
  if (m) {
    const [x, y] = [Number(m[1]), Number(m[2])]
    if (x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127)) return 'private'
    return 'public'
  }
  if (/^f[cd]/i.test(a) || /^fe[89ab]/i.test(a)) return 'private'
  return 'public'
}

/**
 * Who to count wrong codes against. Through a tunnel every visitor arrives
 * from the tunnel's own address, so use the client address it passes on.
 * A visitor can fake these headers to dodge the per-address limit; the
 * global one still holds.
 */
export function clientAddr(ip: string | undefined, headers: IncomingMessage['headers'] | undefined = {}): string {
  const h = (k: string) => { const v = headers?.[k]; return (Array.isArray(v) ? v[0] : v)?.split(',')[0]?.trim() || '' }
  const fwd = h('cf-connecting-ip') || h('true-client-ip') || h('fly-client-ip') || h('x-real-ip') || h('x-forwarded-for')
  return (fwd || ip || '?').replace(/^::ffff:/, '')
}

export const reqKind = (req: IncomingMessage) => addrKind(req.socket?.remoteAddress, req.headers)

/** Who joins `home` without a code. */
export const autoHome = (mode: PairingMode, kind: AddrKind) => mode === 'auto' && kind !== 'public'

export type ClaimResult =
  | { ok: true; holder: object; token: string }
  | { ok: false; error: string }

export class Pairing {
  private codes = new Map<string, { holder: object; expiresAt: number }>()
  private byHolder = new Map<object, string>()
  private wrong = new Map<string, number[]>()
  private wrongAll: number[] = []
  private revokedTokens = new Set<string>()

  constructor(
    private now: () => number = Date.now,
    private pickIndex: (n: number) => number = n => randomInt(n),
    private token: () => string = () => randomBytes(32).toString('base64url'),
  ) {}

  /** A fresh code for this glasses client; its previous one stops working. */
  issue(holder: object): { code: string; expiresAt: number } {
    this.release(holder)
    let code = ''
    do {
      code = ''
      for (let i = 0; i < CODE_LEN; i++) code += CODE_ALPHABET[this.pickIndex(CODE_ALPHABET.length)]
    } while (this.codes.has(code))
    const expiresAt = this.now() + CODE_TTL_MS
    this.codes.set(code, { holder, expiresAt })
    this.byHolder.set(holder, code)
    return { code, expiresAt }
  }

  /** The glasses left, or paired: its code is gone. */
  release(holder: object) {
    const c = this.byHolder.get(holder)
    if (c) { this.codes.delete(c); this.byHolder.delete(holder) }
  }

  codeOf(holder: object) { return this.byHolder.get(holder) ?? null }

  private recent(list: number[]) {
    const since = this.now() - WRONG_WINDOW_MS
    while (list.length && list[0] < since) list.shift()
    return list
  }

  /** How long `addr` must wait, in ms (0 = it may try). */
  lockedFor(addr: string): number {
    const mine = this.recent(this.wrong.get(addr) ?? [])
    const all = this.recent(this.wrongAll)
    if (mine.length >= WRONG_PER_ADDR) return mine[0] + WRONG_WINDOW_MS - this.now()
    if (all.length >= WRONG_GLOBAL) return all[0] + WRONG_WINDOW_MS - this.now()
    return 0
  }

  /** The laptop page typed a code. Works once, within CODE_TTL_MS, and not while `addr` is locked out. */
  claim(input: unknown, addr: string): ClaimResult {
    const wait = this.lockedFor(addr)
    if (wait > 0) return { ok: false, error: `too many wrong codes, try again in ${Math.ceil(wait / 60_000)} min` }
    const code = normalizeCode(input)
    const hit = code ? this.codes.get(code) : undefined
    if (!hit || hit.expiresAt <= this.now()) {
      const t = this.now()
      this.wrong.set(addr, [...this.recent(this.wrong.get(addr) ?? []), t])
      this.wrongAll.push(t)
      if (hit) this.release(hit.holder)
      return { ok: false, error: !code ? 'a code is 6 letters and digits' : hit ? 'that code expired, the glasses show a new one' : 'no glasses are showing that code' }
    }
    this.release(hit.holder)
    return { ok: true, holder: hit.holder, token: this.token() }
  }

  revoke(token: string) { this.revokedTokens.add(token) }
  revoked(token: string) { return this.revokedTokens.has(token) }
}
