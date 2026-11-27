import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { SCREEN_H, SCREEN_W } from './hud'
import { ICON_BOX, ICON_CELLS, ICON_PX, ICON_SLOTS, encodePng, iconCells, iconGray, iconPng } from './icons'
import { SLOTS } from '../tracker/haloSources'

/** Decode the PNGs encodePng writes (8-bit gray, one IDAT, filter 0). */
function decode(png: Uint8Array) {
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength)
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  let o = 8, w = 0, h = 0
  const idat: Uint8Array[] = []
  const types: string[] = []
  while (o < png.length) {
    const len = dv.getUint32(o)
    const type = String.fromCharCode(...png.subarray(o + 4, o + 8))
    const data = png.subarray(o + 8, o + 8 + len)
    types.push(type)
    if (type === 'IHDR') { w = dv.getUint32(o + 8); h = dv.getUint32(o + 12); expect([...data.subarray(8)]).toEqual([8, 0, 0, 0, 0]) }
    if (type === 'IDAT') idat.push(data)
    o += 12 + len
  }
  expect(types).toEqual(['IHDR', 'IDAT', 'IEND'])
  const raw = inflateSync(Buffer.concat(idat)) // checks the zlib header and adler32
  const px = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    expect(raw[y * (w + 1)]).toBe(0)
    px.set(raw.subarray(y * (w + 1) + 1, (y + 1) * (w + 1)), y * w)
  }
  return { w, h, px }
}

describe('corner icons', () => {
  it('has a 16 x 16 picture for every Halo slot', () => {
    expect(ICON_SLOTS.sort()).toEqual(SLOTS.map(s => s.id).sort())
    for (const id of ICON_SLOTS) {
      const cells = iconCells(id)!
      expect(cells).toHaveLength(ICON_CELLS)
      for (const row of cells) expect(row).toHaveLength(ICON_CELLS)
      // Something lit, something dark.
      const lit = cells.flat().filter(Boolean).length
      expect(lit).toBeGreaterThan(30)
      expect(lit).toBeLessThan(ICON_CELLS * ICON_CELLS - 30)
    }
    expect(iconCells('nope')).toBeNull()
  })

  it('fits an image container inside the display (SDK: width 20..288, height 20..144)', () => {
    expect(ICON_BOX.w).toBeGreaterThanOrEqual(20)
    expect(ICON_BOX.w).toBeLessThanOrEqual(288)
    expect(ICON_BOX.h).toBeGreaterThanOrEqual(20)
    expect(ICON_BOX.h).toBeLessThanOrEqual(144)
    expect(ICON_BOX.x + ICON_BOX.w).toBeLessThanOrEqual(SCREEN_W)
    expect(ICON_BOX.y + ICON_BOX.h).toBeLessThanOrEqual(SCREEN_H)
  })

  it('encodes a valid PNG with the same pixels', () => {
    for (const id of [...ICON_SLOTS, null]) {
      const { w, h, px } = decode(Uint8Array.from(iconPng(id)))
      expect([w, h]).toEqual([ICON_PX, ICON_PX])
      expect(px).toEqual(iconGray(id))
    }
    expect(iconGray(null).every(v => v === 0)).toBe(true)
    // More than one stored block.
    const big = new Uint8Array(300 * 300).map((_, i) => i & 0xff)
    expect(decode(encodePng(300, 300, big)).px).toEqual(big)
  })

  it('scales each cell to a 3 x 3 block', () => {
    const cells = iconCells('chat')!
    const g = iconGray('chat')
    const s = ICON_PX / ICON_CELLS
    for (let y = 0; y < ICON_PX; y++) for (let x = 0; x < ICON_PX; x++)
      expect(g[y * ICON_PX + x]).toBe(Math.round(cells[Math.floor(y / s)][Math.floor(x / s)] * 255))
  })
})
