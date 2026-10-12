/**
 * Messages between the laptop tracker page and the phone glasses page, carried
 * by the WebSocket relay in server/relay.ts (hosted by the Vite dev server).
 *
 * The phone is a THIN CLIENT: the tracker composes the finished HUD text, the
 * phone only pushes it to the glasses and reports back. All the maths stays on
 * the laptop, where devtools are.
 */

export const RELAY_PATH = '/relay'

export type Role = 'tracker' | 'glasses'

export type ToGlasses =
  /** A complete text frame for the single full-screen container. */
  | { t: 'frame'; seq: number; text: string }
  | { t: 'ping'; id: number; sentAt: number }

export type GlassesInput = 'click' | 'double' | 'scrollUp' | 'scrollDown' | 'hold' | 'holdRelease'

export type ToTracker =
  | { t: 'pong'; id: number; sentAt: number }
  /** Sent after each push to the glasses completes. pushMs = textContainerUpgrade round trip. */
  | { t: 'shown'; seq: number; ok: boolean; pushMs: number; fps: number }
  | { t: 'input'; kind: GlassesInput }
  | { t: 'status'; bridge: 'waiting' | 'ready'; created?: number }

/** Sent by the relay itself to everyone whenever the set of peers changes. */
export type FromRelay = { t: 'peers'; tracker: number; glasses: number }
