import { describe, expect, it } from 'vitest'
import { checkControl, isControlAction, snap, stepControl } from './controls'

describe('phone controls', () => {
  it('accepts only the listed settings, with the right type', () => {
    expect(checkControl('haloHands', false)).toEqual({ key: 'haloHands', value: false })
    expect(checkControl('haloRingOnly', true)).toEqual({ key: 'haloRingOnly', value: true })
    expect(checkControl('haloHands', 'no')).toBeNull()
    expect(checkControl('haloBoxDeg', true)).toBeNull()
    expect(checkControl('sim', true)).toBeNull() // not for the phone
    expect(checkControl('haloIcons', {})).toBeNull()
    expect(checkControl('toString', 1)).toBeNull() // no prototype keys
    expect(checkControl(undefined, 1)).toBeNull()
  })

  it('keeps numbers in range and on the step grid', () => {
    expect(checkControl('haloBoxDeg', 4.2)).toEqual({ key: 'haloBoxDeg', value: 4.2 })
    expect(checkControl('haloBoxDeg', 99)).toEqual({ key: 'haloBoxDeg', value: 15 })
    expect(checkControl('haloBoxDeg', Number.NaN)).toBeNull()
    expect(checkControl('haloHoldMs', -5)).toEqual({ key: 'haloHoldMs', value: 0 })
    expect(snap('haloHoldMs', 849)).toBe(800)
  })

  it('steps without float noise and stops at the ends', () => {
    expect(stepControl('haloBoxDeg', 4.2, 1)).toBe(4.4)
    expect(stepControl('haloBoxDeg', 4.2, -1)).toBe(4)
    expect(stepControl('haloBoxDeg', 1, -1)).toBe(1)
    expect(stepControl('haloHoldMs', 800, 1)).toBe(900)
    expect(stepControl('haloHoldMs', 3000, 1)).toBe(3000)
  })

  it('knows its actions', () => {
    for (const a of ['halo', 'arrange', 'setup', 'resetIcons']) expect(isControlAction(a)).toBe(true)
    expect(isControlAction('restart')).toBe(false)
    expect(isControlAction(3)).toBe(false)
  })
})
