/**
 * Pixel-art slot icons for the corner of an open Halo card.
 *
 * Why a fixed corner and not on the icons themselves: an image container's
 * position is fixed when the page is built. Moving one means a full
 * rebuildPageContainer and a fresh bitmap over BLE, at most 4 image containers
 * fit on a page (Halo has 5 slots), and a rebuild in flight makes the host
 * unreliable for other calls (display.ts rule 2). So the world-locked icons
 * stay text, and the card, which is head-locked, shows its slot's picture in
 * one image container that never moves. Only its bitmap changes, once per card.
 *
 * Each icon is a square of n x n cells filling ICON_PX x ICON_PX (48 px) on
 * the HUD (cellSpans): most are 16 x 16 at 3 px a cell, the events slot is
 * Conference Confetti's 10 x 10 logo at 5 px a cell. '#' is full brightness,
 * '+' half, anything else off. The glasses take it as a PNG (the host decodes
 * it and converts to 4-bit gray), the laptop previews draw the cells straight
 * onto their canvas.
 */
import { SCREEN_W } from './hud'

export const ICON_PX = 48

/**
 * Pixel span [from, to) of each of n cells across ICON_PX: cells of
 * round(ICON_PX / n) px, centred, the outer ones clipped to the box. So 16
 * cells are 3 px each, and 10 cells are 5 px with the outer two 4 px (no cell
 * doubles in width, which a plain resample of 10 into 48 would do).
 */
export function cellSpans(n: number): [number, number][] {
  const s = Math.round(ICON_PX / n)
  const off = Math.floor((ICON_PX - n * s) / 2)
  return Array.from({ length: n }, (_, i) => [Math.max(0, off + i * s), Math.min(ICON_PX, off + (i + 1) * s)])
}

/** Where the image container sits: top right, inside the display, centred on rows 0 and 1. */
export const ICON_BOX = { x: SCREEN_W - ICON_PX - 12, y: 3, w: ICON_PX, h: ICON_PX } as const

/** Card text on rows that reach this low stops short of the icon (rows 0 and 1), 16 px clear of it. */
export const ICON_TEXT_RIGHT = ICON_BOX.x - 16

const ART: Record<string, string[]> = {
  // Speech bubble with three dots.
  chat: [
    '................',
    '..############..',
    '.#............#.',
    '#..............#',
    '#..............#',
    '#..##..##..##..#',
    '#..##..##..##..#',
    '#..............#',
    '#..............#',
    '.#............#.',
    '..###...#######.',
    '....#..#........',
    '....#.#.........',
    '....##..........',
    '....#...........',
    '................',
  ],
  // A globe with "JB" across the middle: the visitor chat on his website, run
  // by his chat agent JB.
  web: [
    '.....######.....',
    '...##..##..##...',
    '..#...#..#...#..',
    '.##############.',
    '.#............#.',
    '#...###.###....#',
    '#.....#.#..#...#',
    '#.....#.###....#',
    '#.....#.#..#...#',
    '#...#.#.#..#...#',
    '#....#..###....#',
    '.#............#.',
    '.##############.',
    '..#...#..#...#..',
    '...##..##..##...',
    '.....######.....',
  ],
  // A cat's head in a circle, after GitHub's mark: the repo.
  repo: [
    '.....######.....',
    '...##########...',
    '..############..',
    '.###.######.###.',
    '.###..####..###.',
    '###..........###',
    '###..........###',
    '##............##',
    '##............##',
    '###..........###',
    '###..........###',
    '.####......####.',
    '.#..##....#####.',
    '..##.#....####..',
    '...###....###...',
    '.....##..##.....',
  ],
  // A spark: the training job on the DGX Spark.
  spark: [
    '.......##.......',
    '.......##.......',
    '.......##.......',
    '......####......',
    '......####......',
    '.....######.....',
    '....########....',
    '################',
    '################',
    '....########....',
    '.....######.....',
    '......####......',
    '......####......',
    '.......##.......',
    '.......##.......',
    '.......##.......',
  ],
  // Conference Confetti's logo (its events), cell for cell from the 10 x 10 original.
  events: [
    '...#..#..#',
    '.....##.#.',
    '.....#....',
    '..##....##',
    '..#.#..##.',
    '.#..##....',
    '.##...#..#',
    '#.##.##...',
    '#..##.....',
    '.##.......',
  ],
}

/** Slots that have a picture. */
export const ICON_SLOTS = Object.keys(ART)

/** Cell brightness 0..1 for `slot`, or null if it has no picture. */
export function iconCells(slot: string): number[][] | null {
  const art = ART[slot]
  if (!art) return null
  return art.map(row => [...row].map(c => (c === '#' ? 1 : c === '+' ? 0.5 : 0)))
}

/** The icon as ICON_PX x ICON_PX 8-bit gray pixels (row-major). All dark when slot is null. */
export function iconGray(slot: string | null): Uint8Array {
  const out = new Uint8Array(ICON_PX * ICON_PX)
  const cells = slot ? iconCells(slot) : null
  if (!cells) return out
  const span = cellSpans(cells.length)
  cells.forEach((row, r) => row.forEach((v, c) => {
    const [y0, y1] = span[r], [x0, x1] = span[c]
    for (let y = y0; y < y1; y++) out.fill(Math.round(v * 255), y * ICON_PX + x0, y * ICON_PX + x1)
  }))
  return out
}

/** Draw the icon's lit cells on a 2D canvas, its ICON_PX box at (x, y). */
export function drawIcon(ctx: CanvasRenderingContext2D, slot: string, x: number, y: number) {
  const cells = iconCells(slot)
  if (!cells) return
  const span = cellSpans(cells.length)
  const alpha = ctx.globalAlpha
  cells.forEach((row, r) => row.forEach((v, c) => {
    if (!v) return
    const [y0, y1] = span[r], [x0, x1] = span[c]
    ctx.globalAlpha = alpha * v
    ctx.fillRect(x + x0, y + y0, x1 - x0, y1 - y0)
  }))
  ctx.globalAlpha = alpha
}

// ── PNG (8-bit grayscale, stored deflate) ───────────────────────────────────
// The SDK takes an encoded image and converts it to 4-bit gray on the host
// (ImageRawDataUpdateResult.imageToGray4Failed). PNG keeps the brightness
// exact; stored (uncompressed) deflate is enough at this size, and the SDK
// LZ4-compresses what it sends over BLE anyway.

let crcTable: Uint32Array | null = null
function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let c = 0xffffffff
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function adler32(bytes: Uint8Array): number {
  let a = 1, b = 0
  for (const v of bytes) { a = (a + v) % 65521; b = (b + a) % 65521 }
  return ((b << 16) | a) >>> 0
}

const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]

function chunk(type: string, data: Uint8Array): number[] {
  const td = new Uint8Array(4 + data.length)
  td.set([...type].map(c => c.charCodeAt(0)))
  td.set(data, 4)
  return [...u32(data.length), ...td, ...u32(crc32(td))]
}

/** Encode w x h 8-bit gray pixels as a PNG file. */
export function encodePng(w: number, h: number, gray: Uint8Array): Uint8Array {
  // Each scanline starts with filter type 0.
  const raw = new Uint8Array(h * (w + 1))
  for (let y = 0; y < h; y++) raw.set(gray.subarray(y * w, y * w + w), y * (w + 1) + 1)
  const z: number[] = [0x78, 0x01]
  for (let o = 0; o < raw.length || o === 0; o += 65535) {
    const n = Math.min(65535, raw.length - o)
    const last = o + n >= raw.length
    z.push(last ? 1 : 0, n & 0xff, n >>> 8, ~n & 0xff, (~n >>> 8) & 0xff)
    for (let i = 0; i < n; i++) z.push(raw[o + i])
    if (last) break
  }
  z.push(...u32(adler32(raw)))
  const ihdr = new Uint8Array([...u32(w), ...u32(h), 8, 0, 0, 0, 0])
  return Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', ihdr),
    ...chunk('IDAT', Uint8Array.from(z)),
    ...chunk('IEND', new Uint8Array(0)),
  ])
}

const pngCache = new Map<string, number[]>()
/** The PNG the glasses get for `slot` (null: a dark square that clears the corner). */
export function iconPng(slot: string | null): number[] {
  const key = slot && ART[slot] ? slot : ''
  let p = pngCache.get(key)
  if (!p) { p = Array.from(encodePng(ICON_PX, ICON_PX, iconGray(key || null))); pngCache.set(key, p) }
  return p
}
