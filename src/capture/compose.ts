/**
 * Pure parts of the capture page (capture.html): which frame to show, where
 * the HUD sits in the video, how it is drawn, and which recording format to
 * use. Kept free of DOM state so it can be tested.
 */
import { LINE_H, SCREEN_H, SCREEN_W, layoutFrame } from '../shared/hud'
import { ICON_BOX, drawIcon } from '../shared/icons'

export type Sync = 'auto' | 'sent' | 'shown'

/**
 * Picks the frame text to draw.
 *
 * 'sent' shows each frame as the tracker (or another app's tap) sends it.
 * 'shown' waits for the glasses page to report that the push reached the G2,
 * so the overlay carries the real BLE delay and never shows a frame the
 * glasses dropped. 'auto' is 'shown' while a glasses page is connected and
 * 'sent' otherwise (no glasses: nothing would ever be confirmed).
 */
export class FrameGate {
  text = ''
  /** When the current text arrived (performance.now ms). */
  at = 0
  private pending = new Map<number, string>()
  private lastShownSeq = -1

  constructor(public sync: Sync = 'auto', public glasses = 0) {}

  private get confirming() {
    return this.sync === 'shown' || (this.sync === 'auto' && this.glasses > 0)
  }

  onFrame(seq: number, text: string, now = 0) {
    if (!this.confirming) return this.set(text, now)
    this.pending.set(seq, text)
    // Keep the map small: the glasses push latest-wins, so old seqs are never confirmed.
    for (const s of this.pending.keys()) if (s < seq - 50) this.pending.delete(s)
    // Nothing on screen yet (page just opened): show the first frame now.
    if (!this.text) this.set(text, now)
  }

  onShown(seq: number, ok: boolean, now = 0) {
    if (!this.confirming || !ok || seq <= this.lastShownSeq) return
    const text = this.pending.get(seq)
    if (text === undefined) return
    this.lastShownSeq = seq
    for (const s of this.pending.keys()) if (s <= seq) this.pending.delete(s)
    this.set(text, now)
  }

  private set(text: string, now: number) {
    if (text !== this.text) this.at = now
    this.text = text
  }
}

/** Where the HUD sits in the output, as fractions of the output frame. */
export interface Placement {
  /** Centre of the HUD rectangle, 0..1 across and down. */
  cx: number
  cy: number
  /** HUD width as a fraction of the output width. The height follows (2:1). */
  width: number
}

export const DEFAULT_PLACEMENT: Placement = { cx: 0.5, cy: 0.42, width: 0.5 }

export function hudRect(outW: number, outH: number, p: Placement) {
  const w = Math.max(16, p.width * outW)
  const h = w * (SCREEN_H / SCREEN_W)
  return { x: p.cx * outW - w / 2, y: p.cy * outH - h / 2, w, h }
}

export function clampPlacement(p: Placement): Placement {
  const c = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo))
  return { cx: c(p.cx, -0.25, 1.25), cy: c(p.cy, -0.25, 1.25), width: c(p.width, 0.08, 2) }
}

export interface HudStyle {
  /** Glyph colour. The G2 is a green micro-LED. */
  color: string
  /** 0..1 */
  opacity: number
  /** Glow radius in HUD pixels (0 = crisp). */
  glow: number
  /** Draw the HUD's 576x288 edge as a faint frame (for lining it up). */
  outline: boolean
}

export const DEFAULT_STYLE: HudStyle = { color: '#4dff7a', opacity: 0.9, glow: 4, outline: false }

/** The CSS font that stands in for the G2 font (the tracker preview uses the same). */
export const HUD_FONT = '20px "Segoe UI Symbol", "Segoe UI", system-ui, -apple-system, sans-serif'

/**
 * Draw one HUD frame into rect on ctx. Glyph positions come from layoutFrame,
 * which measures with the device font metrics (pretext), so spacing matches
 * the glasses even though the drawing font is a stand-in.
 *
 * Uses 'lighter' (additive) compositing: the HUD only adds light, like the
 * waveguide does over the real world, so dark scenery stays dark.
 */
export function drawHud(
  ctx: CanvasRenderingContext2D,
  text: string,
  rect: { x: number; y: number; w: number; h: number },
  style: HudStyle,
  /** The corner icon's slot (halo's open card), drawn where the glasses' image container is. */
  icon: string | null = null,
) {
  const k = rect.w / SCREEN_W
  ctx.save()
  ctx.translate(rect.x, rect.y)
  ctx.scale(k, k)
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.max(0, Math.min(1, style.opacity))
  if (style.outline) {
    ctx.strokeStyle = style.color
    ctx.globalAlpha *= 0.35
    ctx.lineWidth = 1.5
    ctx.strokeRect(0, 0, SCREEN_W, SCREEN_H)
    ctx.globalAlpha = Math.max(0, Math.min(1, style.opacity))
  }
  ctx.fillStyle = style.color
  ctx.font = HUD_FONT
  ctx.textBaseline = 'middle'
  if (style.glow > 0) {
    ctx.shadowColor = style.color
    ctx.shadowBlur = style.glow * k * 2
  }
  for (const g of layoutFrame(text)) {
    if (g.y + LINE_H > SCREEN_H + 1) continue // rows past 270 px never reach the device
    ctx.fillText(g.ch, g.x, g.y + LINE_H / 2)
  }
  if (icon) drawIcon(ctx, icon, ICON_BOX.x, ICON_BOX.y)
  ctx.restore()
}

/** First recording format the browser supports. Safari only does mp4; Chrome does both. */
export function pickMime(isSupported: (t: string) => boolean): string {
  const order = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ]
  return order.find(t => { try { return isSupported(t) } catch { return false } }) ?? ''
}

export const extFor = (mime: string) => (mime.startsWith('video/mp4') ? 'mp4' : 'webm')

const stamp = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/** File name like g2-capture-20261126-024400.mp4, in local time. */
export function fileName(d: Date, mime: string) {
  return `g2-capture-${stamp(d)}.${extFor(mime)}`
}

/** File name like g2-still-20261126-024400-hud.png. */
export function stillName(d: Date, tag: string) {
  return `g2-still-${stamp(d)}-${tag}.png`
}

/**
 * Even Hub listing screenshots are the glasses display itself: the simulator
 * exports a 576x288 PNG of the framebuffer, pure green, no glow
 * (hub.evenrealities.com/docs/test/simulator, "Screenshot"). This style draws
 * a frame the same way, so a still taken here can stand in for one.
 */
export const STILL_STYLE: HudStyle = { color: '#00ff00', opacity: 1, glow: 0, outline: false }

/** One HUD frame as a 576x288 listing still: green on black, or on transparent like the simulator. */
export function drawHudStill(ctx: CanvasRenderingContext2D, text: string, transparent = false, icon: string | null = null) {
  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = 1
  if (transparent) ctx.clearRect(0, 0, SCREEN_W, SCREEN_H)
  else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, SCREEN_W, SCREEN_H) }
  ctx.restore()
  drawHud(ctx, text, { x: 0, y: 0, w: SCREEN_W, h: SCREEN_H }, STILL_STYLE, icon)
}

/**
 * The widest crop of an outW x outH frame with the HUD's 2:1 shape, centred
 * on the HUD where the frame allows. A 16:9 camera frame keeps its full width
 * and loses a strip top and bottom; the desk, laptop and icons stay in.
 */
export function wideCrop(outW: number, outH: number, hud: { x: number; y: number; w: number; h: number }, aspect = SCREEN_W / SCREEN_H) {
  const w = Math.round(Math.min(outW, outH * aspect))
  const h = Math.round(w / aspect)
  const clamp = (v: number, hi: number) => Math.round(Math.min(Math.max(v, 0), Math.max(0, hi)))
  return { x: clamp(hud.x + hud.w / 2 - w / 2, outW - w), y: clamp(hud.y + hud.h / 2 - h / 2, outH - h), w, h }
}

/**
 * Size and offset to draw a video of vw x vh so it covers outW x outH
 * (like CSS object-fit: cover), mirrored or not.
 */
export function coverFit(vw: number, vh: number, outW: number, outH: number) {
  if (!vw || !vh) return { x: 0, y: 0, w: outW, h: outH }
  const s = Math.max(outW / vw, outH / vh)
  const w = vw * s, h = vh * s
  return { x: (outW - w) / 2, y: (outH - h) / 2, w, h }
}
