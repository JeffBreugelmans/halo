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

  it('hold toggles the status row everywhere', () => {
    for (const mode of MODES) expect(route('hold', 'unknown', st(mode)).do).toBe('toggleStatus')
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
