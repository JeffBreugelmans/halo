/**
 * Frame tap for OTHER Even Hub apps, so capture.html can film them too.
 *
 * Copy this file into the app's glasses page and call frame() with the same
 * text you just pushed to the G2 (after textContainerUpgrade resolves, so the
 * capture shows what really reached the glasses). It connects to a spatialG2
 * dev server's relay as a 'source', which only capture pages hear: it never
 * reaches spatialG2's own tracker or glasses.
 *
 *   import { captureTap } from './tap'
 *   const tap = captureTap('ws://192.168.68.83:4173/relay')   // the laptop running spatialG2's `npm run dev`
 *   await bridge.textContainerUpgrade(...)
 *   tap.frame(text)
 *
 * The capture page lays text out as one full-screen text container (rows of
 * 27 px from the top-left), which is how spatialG2 and confetti-engine draw.
 * An app with several containers can send each container's text placed in
 * one string, or extend the message (see protocol.ts) when it needs to.
 *
 * No dependencies, never throws, drops frames while disconnected.
 */
export interface CaptureTap {
  frame(text: string): void
  close(): void
}

export function captureTap(relayUrl: string): CaptureTap {
  let ws: WebSocket | null = null
  let seq = 0
  let closed = false
  let last = ''
  const url = (() => {
    try {
      const u = new URL(relayUrl)
      u.searchParams.set('role', 'source')
      return u.toString()
    } catch { return '' }
  })()

  const open = () => {
    if (closed || !url) return
    try { ws = new WebSocket(url) } catch { return }
    // Resend the current frame on (re)connect, so a capture never waits for a change.
    ws.onopen = () => { if (last) send(last) }
    ws.onclose = () => { ws = null; setTimeout(open, 2000) }
    ws.onerror = () => { /* onclose follows */ }
  }
  const send = (text: string) => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'frame', seq: ++seq, text }))
  }
  open()
  return {
    frame(text: string) { last = text; send(text) },
    close() { closed = true; ws?.close() },
  }
}
