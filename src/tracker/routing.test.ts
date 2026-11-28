import { describe, expect, it } from 'vitest'
import type { GlassesInput, InputSource } from '../shared/protocol'
import { MODES, type Mode } from './frames'
import { route, type RouteState } from './routing'

const st = (mode: Mode, extra: Partial<RouteState> = {}): RouteState => ({ mode, focused: null, calibSamples: 0, ...extra })
const SOURCES: InputSource[] = ['ring', 'left', 'right', 'unknown']

describe('input routing', () => {
  it('an untagged swipe can leave every mode (map and doc included)', () => {
    for (const mode of MODES) {
      for (const kind of ['scrollUp', 'scrollDown'] as GlassesInput[]) {
        expect(route(kind, 'unknown', st(mode)).do, `${mode} ${kind}`).toBe('cycleMode')
      }
    }
  })

  it('temple swipes leave map and doc; only the ring drives the screen', () => {
    for (const src of ['left', 'right', 'unknown'] as InputSource[]) {
      expect(route('scrollDown', src, st('map')).do).toBe('cycleMode')
      expect(route('scrollDown', src, st('doc')).do).toBe('cycleMode')
    }
    expect(route('scrollUp', 'ring', st('map'))).toEqual({ do: 'zoomMap', dz: 0.5 })
    expect(route('scrollDown', 'ring', st('map'))).toEqual({ do: 'zoomMap', dz: -0.5 })
    expect(route('scrollDown', 'ring', st('doc'))).toEqual({ do: 'scrollDoc', dir: 1 })
  })

  it('double-tap and hold-release never do anything on the tracker', () => {
    for (const mode of MODES) for (const src of SOURCES) {
      expect(route('double', src, st(mode, { focused: 'notes', calibSamples: 3 })).do).toBe('none')
      expect(route('holdRelease', src, st(mode)).do).toBe('none')
    }
  })

  it('hold toggles the status row everywhere but halo, where a stray hold does nothing', () => {
    for (const mode of MODES) expect(route('hold', 'unknown', st(mode)).do).toBe(mode === 'halo' ? 'none' : 'toggleStatus')
  })

  it('taps capture in aim/calib, act on a focused panel, else pin; map centres; others go to aim', () => {
    expect(route('click', 'unknown', st('aim')).do).toBe('captureAim')
    expect(route('click', 'unknown', st('calib')).do).toBe('captureCalib')
    expect(route('click', 'left', st('panels', { focused: 'clock' }))).toEqual({ do: 'panelAction', id: 'clock' })
    expect(route('click', 'left', st('panels')).do).toBe('dropPin')
    expect(route('click', 'ring', st('map')).do).toBe('centreMap')
    for (const mode of ['test', 'readout', 'world', 'doc'] as Mode[]) {
      expect(route('click', 'unknown', st(mode))).toEqual({ do: 'setMode', mode: 'aim' })
    }
  })

  it('a swipe on a focused panel scrolls it, from any source', () => {
    for (const src of SOURCES) {
      expect(route('scrollUp', src, st('panels', { focused: 'notes' }))).toEqual({ do: 'panelScroll', id: 'notes', dir: -1 })
    }
  })

  it('calibration: swipe up undoes a tap, swipe down leaves (taps kept by the caller)', () => {
    expect(route('scrollUp', 'left', st('calib', { calibSamples: 2 })).do).toBe('undoCalib')
    expect(route('scrollUp', 'left', st('calib', { calibSamples: 0 }))).toEqual({ do: 'cycleMode', dir: -1 })
    expect(route('scrollDown', 'left', st('calib', { calibSamples: 2 }))).toEqual({ do: 'cycleMode', dir: 1 })
  })
})

describe('halo routing', () => {
  it('look and grab: a hold with no card open points, release and a tap end it, a tap answers a grab card', () => {
    const st = (h: object) => ({ mode: 'halo' as const, focused: null, calibSamples: 0, halo: { open: false, canTalk: false, talking: false, ...h } })
    expect(route('hold', 'unknown', st({ canPoint: true }))).toEqual({ do: 'haloPoint', on: true })
    expect(route('holdRelease', 'unknown', st({ pointing: true }))).toEqual({ do: 'haloPoint', on: false })
    expect(route('click', 'unknown', st({ pointing: true }))).toEqual({ do: 'haloPoint', on: false })
    expect(route('click', 'unknown', st({ grab: true }))).toEqual({ do: 'grabTap' })
    // An open card still talks; setup still skips; nowhere to point does nothing.
    expect(route('hold', 'unknown', st({ open: true, canTalk: true, canPoint: true }))).toEqual({ do: 'haloTalk', on: true })
    expect(route('hold', 'unknown', st({ setup: true, canPoint: true }))).toEqual({ do: 'haloSkipSetup' })
    expect(route('hold', 'unknown', st({}))).toEqual({ do: 'none' })
  })

  const halo = (open: boolean, canTalk = false, talking = false) =>
    ({ mode: 'halo' as const, focused: null, calibSamples: 0, halo: { open, canTalk, talking } })

  it('tap acts on the card; a tap while talking ends the talk', () => {
    expect(route('click', 'unknown', halo(true))).toEqual({ do: 'haloTap' })
    expect(route('click', 'unknown', halo(false))).toEqual({ do: 'haloTap' })
    expect(route('click', 'unknown', halo(true, true, true))).toEqual({ do: 'haloTalk', on: false })
  })

  it('any swipe moves on an open card, and still changes mode with none open', () => {
    for (const src of ['ring', 'left', 'right', 'unknown'] as InputSource[]) {
      expect(route('scrollDown', src, halo(true))).toEqual({ do: 'haloMove', dir: 1 })
      expect(route('scrollUp', src, halo(false))).toEqual({ do: 'cycleMode', dir: -1 })
    }
  })

  it('double-tap closes an open card; with no card, or while arranging, it does nothing here', () => {
    expect(route('double', 'unknown', halo(true))).toEqual({ do: 'haloClose' })
    expect(route('double', 'ring', halo(false))).toEqual({ do: 'none' })
    const arranging = { ...halo(true), halo: { ...halo(true).halo, arranging: true } }
    expect(route('double', 'unknown', arranging)).toEqual({ do: 'none' })
  })

  it('hold is push-to-talk on a chat card, else nothing (the status row is S on the laptop)', () => {
    expect(route('hold', 'unknown', halo(true, true))).toEqual({ do: 'haloTalk', on: true })
    expect(route('holdRelease', 'unknown', halo(true, true, true))).toEqual({ do: 'haloTalk', on: false })
    expect(route('hold', 'unknown', halo(true, false))).toEqual({ do: 'none' })
    expect(route('holdRelease', 'unknown', halo(true, true, false))).toEqual({ do: 'none' })
  })

  it('setup: hold skips it and swipes stay in halo; no face: swipes move the away list', () => {
    const st = (h: object) => ({ mode: 'halo' as const, focused: null, calibSamples: 0, halo: { open: false, canTalk: false, talking: false, ...h } })
    expect(route('hold', 'unknown', st({ setup: true }))).toEqual({ do: 'haloSkipSetup' })
    expect(route('scrollUp', 'left', st({ setup: true }))).toEqual({ do: 'haloMove', dir: -1 })
    expect(route('click', 'unknown', st({ setup: true }))).toEqual({ do: 'haloTap' })
    expect(route('scrollDown', 'ring', st({ away: true }))).toEqual({ do: 'haloMove', dir: 1 })
    expect(route('click', 'ring', st({ away: true }))).toEqual({ do: 'haloTap' })
  })

  it('arrange mode: hold grabs, release or a tap drops, a tap finishes, a swipe cancels a move', () => {
    const st = (h: object) => ({ mode: 'halo' as const, focused: null, calibSamples: 0, halo: { open: false, canTalk: false, talking: false, arranging: true, ...h } })
    expect(route('hold', 'ring', st({ canPoint: true }))).toEqual({ do: 'haloDrag', on: true })
    expect(route('holdRelease', 'ring', st({ dragging: true }))).toEqual({ do: 'haloDrag', on: false })
    expect(route('click', 'ring', st({ dragging: true }))).toEqual({ do: 'haloDrag', on: false })
    expect(route('click', 'ring', st({}))).toEqual({ do: 'haloArrangeDone' })
    expect(route('scrollDown', 'left', st({}))).toEqual({ do: 'none' })
    expect(route('scrollUp', 'ring', st({ dragging: true }))).toEqual({ do: 'haloDragCancel' })
    expect(route('scrollDown', 'left', st({ dragging: true }))).toEqual({ do: 'haloDragCancel' })
    expect(route('hold', 'unknown', st({ arranging: false }))).toEqual({ do: 'none' })
  })
})
