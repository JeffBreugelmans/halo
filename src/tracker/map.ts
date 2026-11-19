/**
 * Map scene: a pannable Web-Mercator world map on the laptop screen, whose
 * glasses layer CONTINUES THE MAP PAST THE MONITOR EDGES. Coastline dots and
 * cities that would fall outside the screen are drawn in the HUD at the
 * world position they would have if the monitor were bigger, so the map
 * appears to carry on past the bezel. Points the screen itself shows are left
 * to the screen.
 *
 * On top of that, a private overlay: the city under the head cursor gets a
 * card in the glasses (local time, day/night) that the screen never shows.
 *
 * Coordinates: "client" = CSS px in the tracker page; the caller supplies
 * client→world conversion (it depends on window placement), so this module
 * stays DOM-free apart from drawMap's canvas context.
 */
import { feature } from 'topojson-client'
import type { Topology, GeometryCollection } from 'topojson-specification'
import landTopo from 'world-atlas/land-110m.json'
import { GLYPH, LINE_H, SCREEN_W, textWidth, type HudItem } from '../shared/hud'
import { DEG, type Pose, type Vec3 } from '../shared/math'
import { projectToHud, type HudModel } from './geometry'
import { CITIES, type City } from './cities'
import type { Rect } from './space'

export interface MapView { lon: number; lat: number; zoom: number }
/** Client px of the view centre. */
export interface MapStage { cx: number; cy: number }

const TILE = 256
const MAX_LAT = 85
export const worldPx = (zoom: number) => TILE * 2 ** zoom

/** lon/lat → normalised Mercator (0..1, y down). */
export function project(lon: number, lat: number): [number, number] {
  const phi = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * DEG
  return [(lon + 180) / 360, (1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2]
}

export function unproject(nx: number, ny: number): [number, number] {
  const lon = nx * 360 - 180
  const lat = (2 * Math.atan(Math.exp(Math.PI * (1 - 2 * ny))) - Math.PI / 2) / DEG
  return [lon, lat]
}

export function toClient(v: MapView, s: MapStage, nx: number, ny: number): { x: number; y: number } {
  const [cx, cy] = project(v.lon, v.lat)
  const W = worldPx(v.zoom)
  return { x: s.cx + (nx - cx) * W, y: s.cy + (ny - cy) * W }
}

export function fromClient(v: MapView, s: MapStage, x: number, y: number): { lon: number; lat: number } {
  const [cx, cy] = project(v.lon, v.lat)
  const W = worldPx(v.zoom)
  const [lon, lat] = unproject(cx + (x - s.cx) / W, cy + (y - s.cy) / W)
  return { lon: ((lon + 540) % 360) - 180, lat }
}

/** Pan by a client-px drag. */
export function panBy(v: MapView, dx: number, dy: number): MapView {
  const [cx, cy] = project(v.lon, v.lat)
  const W = worldPx(v.zoom)
  const [lon, lat] = unproject(cx - dx / W, Math.max(0.02, Math.min(0.98, cy - dy / W)))
  return { ...v, lon: ((lon + 540) % 360) - 180, lat }
}

/** Zoom about a client point, keeping that point fixed. */
export function zoomAt(v: MapView, s: MapStage, x: number, y: number, dz: number): MapView {
  const zoom = Math.max(1, Math.min(7, v.zoom + dz))
  const at = fromClient(v, s, x, y)
  const after = { ...v, zoom }
  const moved = toClient(after, s, ...project(at.lon, at.lat))
  return panBy(after, x - moved.x, y - moved.y)
}

// ── Land data ───────────────────────────────────────────────────────────────

export interface Land {
  /** Each ring as interleaved normalised x,y. */
  rings: Float64Array[]
  /** Per ring [minX, minY, maxX, maxY], normalised. */
  boxes: Float64Array[]
}

let landCache: Land | null = null

export function loadLand(): Land {
  if (landCache) return landCache
  const topo = landTopo as unknown as Topology<{ land: GeometryCollection }>
  const fc = feature(topo, topo.objects.land) as unknown as GeoJSON.FeatureCollection
  const rings: Float64Array[] = []
  const boxes: Float64Array[] = []
  for (const f of fc.features) {
    const g = f.geometry
    const polys = g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : []
    for (const poly of polys) for (const ring of poly) {
      const pts = unwrapRing(ring as [number, number][])
      const a = new Float64Array(pts.length * 2)
      const b = new Float64Array([Infinity, Infinity, -Infinity, -Infinity])
      pts.forEach(([lon, lat], i) => {
        const [x, y] = project(lon, lat)
        a[i * 2] = x; a[i * 2 + 1] = y
        b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y)
      })
      rings.push(a); boxes.push(b)
    }
  }
  return (landCache = { rings, boxes })
}

/**
 * Make a ring's longitudes continuous across the antimeridian. world-atlas has
 * rings (Fiji, Chukotka, Wrangel, Antarctica) with segments that jump from
 * about +179° to -180°. Drawn as they are, each jump becomes a line straight
 * across the world. After unwrapping, a ring may extend a little past ±180°;
 * the neighbouring world copy draws that part.
 *
 * A ring that goes around a pole (Antarctica) crosses an odd number of times
 * and ends 360° from where it started. It is closed along the pole, which
 * projects onto the map's top or bottom edge (MAX_LAT). sampleCoast skips
 * those edge segments, so they are filled but not drawn as coast.
 */
export function unwrapRing(ring: [number, number][]): [number, number][] {
  const out: [number, number][] = []
  let off = 0
  ring.forEach(([lon, lat], i) => {
    if (i > 0) {
      const d = lon + off - out[i - 1][0]
      if (d > 180) off -= 360
      else if (d < -180) off += 360
    }
    out.push([lon + off, lat])
  })
  if (out.length > 1) {
    const first = out[0], last = out[out.length - 1]
    if (Math.abs(last[0] - first[0]) > 180) {
      const pole = ring.reduce((s, p) => s + p[1], 0) < 0 ? -90 : 90
      out.push([last[0], pole], [first[0], pole])
    }
  }
  return out
}

const overlaps = (a: Rect, b: Rect) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0
const within = (r: Rect, x: number, y: number) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1

/**
 * World copies needed to cover client x in [x0, x1], as x offsets in client
 * px (the map wraps east-west). Unwrapped rings reach slightly past ±180°, so
 * each copy is treated as a little wider than one world. Capped so that a
 * huge window at zoom 1 can't ask for hundreds of copies.
 */
export function wrapOffsets(v: MapView, s: MapStage, x0: number, x1: number): number[] {
  const W = worldPx(v.zoom)
  const base = s.cx - project(v.lon, v.lat)[0] * W
  const k0 = Math.max(-20, Math.ceil((x0 - base - 1.05 * W) / W))
  const k1 = Math.min(20, Math.floor((x1 - base + 0.05 * W) / W))
  const out: number[] = []
  for (let k = k0; k <= k1; k++) out.push(k * W)
  return out
}

/** Normalised y of the map's top and bottom edges (MAX_LAT), where pole closures run. */
const EDGE_Y = [project(0, MAX_LAT)[1], project(0, -MAX_LAT)[1]]
const onEdge = (ny0: number, ny1: number) => EDGE_Y.some(e => Math.abs(ny0 - e) < 1e-9 && Math.abs(ny1 - e) < 1e-9)

/** Points every stepPx (client px) along the coastlines, inside `win`. */
export function sampleCoast(land: Land, v: MapView, s: MapStage, win: Rect, stepPx: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = []
  const [cx, cy] = project(v.lon, v.lat)
  const W = worldPx(v.zoom)
  for (const off of wrapOffsets(v, s, win.x0, win.x1)) {
    const X = (nx: number) => s.cx + (nx - cx) * W + off
    const Y = (ny: number) => s.cy + (ny - cy) * W
    land.rings.forEach((ring, i) => {
      const b = land.boxes[i]
      if (!overlaps({ x0: X(b[0]), y0: Y(b[1]), x1: X(b[2]), y1: Y(b[3]) }, win)) return
      let carry = 0
      for (let j = 2; j < ring.length; j += 2) {
        if (onEdge(ring[j - 1], ring[j + 1])) { carry = 0; continue }
        const x0 = X(ring[j - 2]), y0 = Y(ring[j - 1]), x1 = X(ring[j]), y1 = Y(ring[j + 1])
        const len = Math.hypot(x1 - x0, y1 - y0)
        let d = stepPx - carry
        while (d <= len) {
          const x = x0 + ((x1 - x0) * d) / len, y = y0 + ((y1 - y0) * d) / len
          if (within(win, x, y)) out.push({ x, y })
          d += stepPx
        }
        carry = len - (d - stepPx)
      }
    })
  }
  return out
}

export function citiesIn(v: MapView, s: MapStage, win: Rect): { city: City; x: number; y: number }[] {
  const out: { city: City; x: number; y: number }[] = []
  for (const off of wrapOffsets(v, s, win.x0, win.x1)) for (const city of CITIES) {
    const p = toClient(v, s, ...project(city.lon, city.lat))
    if (within(win, p.x + off, p.y)) out.push({ city, x: p.x + off, y: p.y })
  }
  return out
}

export function nearestCity(v: MapView, s: MapStage, x: number, y: number, maxPx: number) {
  const all = citiesIn(v, s, { x0: x - maxPx, y0: y - maxPx, x1: x + maxPx, y1: y + maxPx })
  let best: (typeof all)[number] | null = null
  for (const c of all) if (!best || Math.hypot(c.x - x, c.y - y) < Math.hypot(best.x - x, best.y - y)) best = c
  return best && Math.hypot(best.x - x, best.y - y) <= maxPx ? best : null
}

// ── Sun ─────────────────────────────────────────────────────────────────────

/** Solar elevation in degrees (low-precision almanac formula, good to ~1°). */
export function sunElevation(lat: number, lon: number, ms: number): number {
  const d = ms / 86_400_000 + 2440587.5 - 2451545.0
  const g = (357.529 + 0.98560028 * d) * DEG
  const q = 280.459 + 0.98564736 * d
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG
  const e = (23.439 - 0.00000036 * d) * DEG
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L))
  const dec = Math.asin(Math.sin(e) * Math.sin(L))
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24
  const H = gmst * 15 * DEG + lon * DEG - ra
  const phi = lat * DEG
  return Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H)) / DEG
}

const dayWord = (elev: number) => (elev > 0 ? 'day' : elev > -6 ? 'twilight' : 'night')

export function cityCard(c: City, now: number): string[] {
  let time = '--:--'
  try {
    time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: c.tz }).format(now)
  } catch { /* unknown zone */ }
  const ns = `${Math.abs(c.lat).toFixed(1)}${c.lat >= 0 ? 'N' : 'S'}`
  const ew = `${Math.abs(c.lon).toFixed(1)}${c.lon >= 0 ? 'E' : 'W'}`
  return [`${c.name}, ${c.country}`, `${time}  ${dayWord(sunElevation(c.lat, c.lon, now))}`, `${ns}  ${ew}`]
}

// ── Glasses layer ───────────────────────────────────────────────────────────

export interface MapHudInput {
  pose: Pose
  hud: HudModel
  land: Land
  view: MapView
  stage: MapStage
  clientToWorld: (x: number, y: number) => Vec3
  /** Client rect where the screen itself shows the map; nothing is drawn there. */
  onScreen: Rect
  /** Client-px area the HUD can currently see (bbox of its footprint), or null. */
  window: Rect | null
  /** Client px between coastline samples. */
  stepPx: number
  /** Head cursor in client px, for the city card. */
  gaze: { x: number; y: number } | null
  now: number
}

export function mapHudItems(inp: MapHudInput): { items: HudItem[]; gazeCity: City | null } {
  const items: HudItem[] = []
  const hudAt = (x: number, y: number) => projectToHud(inp.pose, inp.hud, inp.clientToWorld(x, y))
  const off = (x: number, y: number) => !within(inp.onScreen, x, y)

  if (inp.window) {
    for (const p of sampleCoast(inp.land, inp.view, inp.stage, inp.window, inp.stepPx)) {
      if (!off(p.x, p.y)) continue
      const h = hudAt(p.x, p.y)
      if (h) items.push({ x: h.x, y: h.y, text: GLYPH.mid })
    }
    // Cities after the coast so they win their row.
    const dotW = textWidth(GLYPH.dot)
    for (const c of citiesIn(inp.view, inp.stage, inp.window)) {
      if (!off(c.x, c.y)) continue
      const h = hudAt(c.x, c.y)
      if (h) items.push({ x: h.x - dotW / 2, y: h.y, text: `${GLYPH.dot} ${c.city.name}`, align: 'left', clip: true })
    }
  }

  let gazeCity: City | null = null
  if (inp.gaze) {
    const near = nearestCity(inp.view, inp.stage, inp.gaze.x, inp.gaze.y, 70)
    const h = near && hudAt(near.x, near.y)
    if (near && h) {
      gazeCity = near.city
      const lines = cityCard(near.city, inp.now)
      const w = lines.reduce((m, l) => Math.max(m, textWidth(l)), 0)
      // Beside the city, on whichever side has room; the city itself stays visible on screen.
      const x = h.x + 16 + w <= SCREEN_W ? h.x + 16 : h.x - 16 - w
      const r0 = Math.floor(h.y / LINE_H)
      lines.forEach((text, i) => items.push({ x, y: (r0 + i) * LINE_H + LINE_H / 2, text, align: 'left', clip: true }))
    }
  }
  return { items, gazeCity }
}

// ── Laptop drawing ──────────────────────────────────────────────────────────

export function drawMap(
  ctx: CanvasRenderingContext2D, land: Land, v: MapView, s: MapStage, w: number, h: number,
  highlight: City | null,
) {
  ctx.fillStyle = '#0a1620'
  ctx.fillRect(0, 0, w, h)
  const [cx, cy] = project(v.lon, v.lat)
  const W = worldPx(v.zoom)

  // Graticule every 30°.
  ctx.strokeStyle = '#13283a'
  ctx.lineWidth = 1
  ctx.beginPath()
  const offs = wrapOffsets(v, s, 0, w)
  for (let lon = -180; lon <= 180; lon += 30) for (const off of offs) {
    const x = s.cx + ((lon + 180) / 360 - cx) * W + off
    if (x >= 0 && x <= w) { ctx.moveTo(x, 0); ctx.lineTo(x, h) }
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = s.cy + (project(0, lat)[1] - cy) * W
    ctx.moveTo(0, y); ctx.lineTo(w, y)
  }
  ctx.stroke()

  ctx.fillStyle = '#16302a'
  ctx.strokeStyle = '#3f8f6a'
  ctx.lineWidth = 1.2
  for (const off of offs) {
    ctx.beginPath()
    for (const ring of land.rings) {
      for (let j = 0; j < ring.length; j += 2) {
        const x = s.cx + (ring[j] - cx) * W + off, y = s.cy + (ring[j + 1] - cy) * W
        j === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
      }
      ctx.closePath()
    }
    ctx.fill('evenodd')
    ctx.stroke()
  }

  ctx.font = '12px ui-monospace, Consolas, monospace'
  ctx.textBaseline = 'middle'
  for (const c of citiesIn(v, s, { x0: -50, y0: -50, x1: w + 50, y1: h + 50 })) {
    const hi = c.city === highlight
    ctx.fillStyle = hi ? '#fbbf24' : '#cbd5e1'
    ctx.beginPath(); ctx.arc(c.x, c.y, hi ? 5 : 3, 0, Math.PI * 2); ctx.fill()
    if (v.zoom >= 2.5 || hi) ctx.fillText(c.city.name, c.x + 7, c.y)
  }
}
