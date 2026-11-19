import { describe, expect, it } from 'vitest'
import { rotationFromEuler, type Pose, type Vec3 } from '../shared/math'
import { composeFrame, layoutFrame } from '../shared/hud'
import type { HudModel } from './geometry'
import {
  citiesIn, fromClient, loadLand, mapHudItems, panBy, project, sampleCoast, sunElevation, toClient, unproject, unwrapRing,
  worldPx, wrapOffsets, zoomAt, type MapView,
} from './map'
import { currentSection, docHudItems, markdownToHtml, noteLines, termsIn, type DocGeom } from './doc'
import { Predictor } from './filter'

const hud: HudModel = { hfovDeg: 25, aim: { yaw: 0, pitch: 0, roll: 0 }, eyeOffset: [0, 0, 0] }
const look = (yaw: number, pitch = 0): Pose => ({ R: rotationFromEuler({ yaw, pitch, roll: 0 }), t: [0, -10, 55] })

describe('map', () => {
  const view: MapView = { lon: 0, lat: 20, zoom: 2 }
  const stage = { cx: 500, cy: 400 }

  it('projects and unprojects', () => {
    const [x, y] = project(4.35, 50.85)
    const [lon, lat] = unproject(x, y)
    expect(lon).toBeCloseTo(4.35); expect(lat).toBeCloseTo(50.85)
    const c = toClient(view, stage, x, y)
    const back = fromClient(view, stage, c.x, c.y)
    expect(back.lon).toBeCloseTo(4.35); expect(back.lat).toBeCloseTo(50.85)
  })

  it('zoomAt keeps the point under the cursor fixed', () => {
    const before = fromClient(view, stage, 700, 300)
    const z = zoomAt(view, stage, 700, 300, 1)
    const after = fromClient(z, stage, 700, 300)
    expect(after.lon).toBeCloseTo(before.lon, 3); expect(after.lat).toBeCloseTo(before.lat, 3)
    expect(z.zoom).toBe(3)
  })

  it('panBy moves the map with the drag', () => {
    const p = panBy(view, 100, 0)
    expect(p.lon).toBeLessThan(view.lon)
  })

  it('samples coastlines evenly inside a window', () => {
    const land = loadLand()
    expect(land.rings.length).toBeGreaterThan(50)
    const win = { x0: 0, y0: 0, x1: 1000, y1: 800 }
    const pts = sampleCoast(land, view, stage, win, 20)
    expect(pts.length).toBeGreaterThan(100)
    for (const p of pts) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(1000) }
    expect(citiesIn(view, stage, win).map(c => c.city.name)).toContain('Paris')
  })

  it('the glasses only draw what lies off the screen', () => {
    const land = loadLand()
    // 1 client px = 1 mm on the screen plane, origin at client (0,0) = camera.
    const clientToWorld = (x: number, y: number): Vec3 => [(x - 500) / 10, -y / 10, 0]
    const base = {
      pose: look(0, -8), hud, land, view, stage, clientToWorld,
      window: { x0: -400, y0: -400, x1: 1400, y1: 1200 }, stepPx: 15, gaze: null, now: 0,
    }
    const all = mapHudItems({ ...base, onScreen: { x0: 0, y0: 0, x1: 0, y1: 0 } }).items
    const none = mapHudItems({ ...base, onScreen: { x0: -1e4, y0: -1e4, x1: 1e4, y1: 1e4 } }).items
    expect(all.length).toBeGreaterThan(0)
    expect(none).toHaveLength(0)
  })

  it('gaze on a city gives a card with its name', () => {
    const land = loadLand()
    const clientToWorld = (x: number, y: number): Vec3 => [(x - 500) / 10, -y / 10, 0]
    const paris = toClient(view, stage, ...project(2.35, 48.86))
    const w = clientToWorld(paris.x, paris.y)
    const yaw = (Math.atan2(w[0], 55) * 180) / Math.PI
    const pitch = (Math.atan2(w[1] + 10, Math.hypot(w[0], 55)) * 180) / Math.PI
    const r = mapHudItems({
      pose: look(yaw, pitch), hud, land, view, stage, clientToWorld,
      onScreen: { x0: -1e4, y0: -1e4, x1: 1e4, y1: 1e4 }, window: null, stepPx: 15,
      gaze: paris, now: Date.UTC(2026, 5, 21, 12),
    })
    expect(r.gazeCity?.name).toBe('Paris')
    expect(layoutFrame(composeFrame(r.items)).map(g => g.ch).join('')).toContain('Paris,France')
  })

  it('no coastline segment jumps across the world at the antimeridian', () => {
    const edge = [project(0, 85)[1], project(0, -85)[1]]
    const onEdge = (y: number) => edge.some(e => Math.abs(y - e) < 1e-9)
    for (const ring of loadLand().rings) {
      for (let j = 2; j < ring.length; j += 2) {
        const jump = Math.abs(ring[j] - ring[j - 2]) > 0.5
        // Only the closure of a polar ring may run the width of the map, and only along its edge.
        if (jump) expect(onEdge(ring[j - 1]) && onEdge(ring[j + 1])).toBe(true)
      }
    }
  })

  it('no coast dots over the open Atlantic at Fiji\'s latitude (antimeridian regression)', () => {
    const v: MapView = { lon: -20, lat: -16, zoom: 3 }
    const s = { cx: 800, cy: 450 }
    const pts = sampleCoast(loadLand(), v, s, { x0: 0, y0: 0, x1: 1600, y1: 900 }, 8)
    const stray = pts.map(p => fromClient(v, s, p.x, p.y)).filter(g => g.lat > -18 && g.lat < -15 && g.lon > -30 && g.lon < 0)
    expect(stray).toEqual([])
    // Still finds real coast in the same window (Brazil, Africa).
    expect(pts.length).toBeGreaterThan(50)
  })

  it('enough world copies to fill a wide stage at zoom 1, and few at high zoom', () => {
    const s = { cx: 960, cy: 540 }
    for (const lon of [-170, 10, 179]) {
      const v: MapView = { lon, lat: 0, zoom: 1 }
      const W = worldPx(v.zoom)
      const base = s.cx - project(v.lon, 0)[0] * W
      const offs = wrapOffsets(v, s, 0, 1920)
      for (let x = 0; x <= 1920; x += 10) {
        expect(offs.some(o => x >= base + o && x <= base + o + W), `lon ${lon} x ${x}`).toBe(true)
      }
    }
    expect(wrapOffsets({ lon: 10, lat: 0, zoom: 6 }, s, 0, 1920).length).toBeLessThanOrEqual(2)
  })

  it('unwrapRing leaves ordinary rings alone and closes a polar ring along the pole', () => {
    const square: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]
    expect(unwrapRing(square)).toEqual(square)
    const fiji: [number, number][] = [[179, -16], [-179, -16], [-179, -17], [179, -17], [179, -16]]
    const u = unwrapRing(fiji)
    expect(u.map(p => p[0])).toEqual([179, 181, 181, 179, 179])
    const polar: [number, number][] = [[-180, -80], [0, -70], [179, -80], [-180, -80]]
    const pu = unwrapRing(polar)
    expect(pu.at(-1)![1]).toBe(-90)
    expect(pu.at(-2)![1]).toBe(-90)
  })

  it('sun: midsummer noon high in Paris, midnight below the horizon', () => {
    expect(sunElevation(48.86, 2.35, Date.UTC(2026, 5, 21, 12))).toBeGreaterThan(60)
    expect(sunElevation(48.86, 2.35, Date.UTC(2026, 5, 21, 0))).toBeLessThan(0)
  })
})

describe('doc', () => {
  const geom: DocGeom = {
    scrollTop: 1000, clientHeight: 800, scrollHeight: 4000,
    headings: [{ text: 'Intro', y: 0 }, { text: 'Method', y: 900 }, { text: 'Results', y: 2500 }, { text: 'End', y: 3800 }],
  }

  it('current section is the last heading above the reading line', () => {
    expect(currentSection(geom)).toBe(1)
  })

  it('draws a scroll bar, headings above and below, and the thumb near the right place', () => {
    const items = docHudItems({
      pose: look(25), hud, geom,
      barTop: [17.5, -1, 0], barBottom: [17.5, -18, 0],
      columnTop: [0, -1, 0], columnBottom: [0, -18, 0], note: null,
    })
    const thumbs = items.filter(i => i.text === '●')
    expect(thumbs.length).toBeGreaterThan(0)
    expect(items.some(i => i.text.includes('◆ Method'))).toBe(true)

    const centre = docHudItems({
      pose: look(0, -9), hud, geom,
      barTop: [17.5, -1, 0], barBottom: [17.5, -18, 0],
      columnTop: [0, -1, 0], columnBottom: [0, -18, 0], note: null,
    })
    expect(centre.some(i => i.text === '^ Method')).toBe(true)
    expect(centre.some(i => i.text === 'v Results')).toBe(true)
  })

  it('composed: the thumb survives its labels, and the current ◆ beats a heading on the same row', () => {
    // Shaped like README + PLAN: "spatialG2 — Plan" and "Idea" sit two lines apart.
    const g: DocGeom = {
      scrollTop: 1300, clientHeight: 800, scrollHeight: 4000,
      headings: [
        { text: 'spatialG2', y: 0 }, { text: 'How it works', y: 300 }, { text: 'Running', y: 600 },
        { text: 'spatialG2 — Plan', y: 1500 }, { text: 'Idea', y: 1560 }, { text: 'Phases', y: 2600 },
      ],
    }
    expect(currentSection(g)).toBe(3)
    const items = docHudItems({
      pose: look(25), hud, geom: g,
      barTop: [17.5, -1, 0], barBottom: [17.5, -18, 0],
      columnTop: [0, -1, 0], columnBottom: [0, -18, 0], note: null,
    })
    const frame = composeFrame(items)
    expect(frame).toContain('◆ spatialG2 - Plan')
    expect(frame).not.toContain('—')
    const thumbsIn = items.filter(i => i.text === '●').length
    expect(thumbsIn).toBeGreaterThan(0)
    expect([...frame].filter(ch => ch === '●').length).toBe(thumbsIn)
  })

  it('finds glossary terms and wraps a note', () => {
    expect(termsIn('We use MediaPipe and then SPAAM.')).toEqual(['MediaPipe', 'SPAAM'])
    expect(termsIn('nothing here')).toEqual([])
    expect(noteLines(['SPAAM'], 200).length).toBeGreaterThan(1)
  })

  it('renders headings, lists and code', () => {
    const html = markdownToHtml('# Title\n\nSome **bold** text.\n\n- one\n- two\n\n```\ncode <x>\n```')
    expect(html).toContain('<h1>Title</h1>')
    expect(html).toContain('<strong>bold</strong>')
    expect(html).toContain('<li>two</li>')
    expect(html).toContain('code &lt;x&gt;')
  })

  it('formats table cells inline, still escaped', () => {
    const html = markdownToHtml('| mode | what |\n| --- | --- |\n| `world` | **corner** <b>dots</b> |')
    expect(html).toContain('<code>world</code>')
    expect(html).toContain('<strong>corner</strong>')
    expect(html).toContain('&lt;b&gt;dots&lt;/b&gt;')
    expect(html).not.toContain('`world`')
  })
})

describe('Predictor', () => {
  it('leads a constant-velocity signal and is a no-op at zero lead', () => {
    const p = new Predictor(1)
    let out = 0
    for (let i = 0; i <= 10; i++) out = p.predict(i * 3, i / 30, 0.1) // 90°/s
    expect(out).toBeCloseTo(30 + 9, 5)
    const q = new Predictor()
    expect(q.predict(5, 0, 0)).toBe(5)
  })
})
