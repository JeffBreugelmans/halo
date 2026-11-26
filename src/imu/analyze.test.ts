import { describe, expect, it } from 'vitest'
import { IMU_GESTURE } from '../tracker/imuGesture'
import { analyze, configLine, guessUnits, sampleRate, toCsv, type Take } from './analyze'

const bump = (deg: number, dur = 500, at = 600) => (t: number) => (t < at || t > at + dur ? 0 : deg * Math.sin((Math.PI * (t - at)) / dur))
/** A take at 50 Hz. pitch/roll in degrees; `axes` says where they land and in what units. */
function take(label: string, ms: number, pitch: (t: number) => number, roll: (t: number) => number = () => 0, accel = false, pitchOn: 'x' | 'y' = 'x'): Take {
  const samples: Take['samples'] = []
  const r = (d: number) => (d * Math.PI) / 180
  for (let t = 0; t <= ms; t += 20) {
    const p = pitch(t), q = roll(t)
    let v: [number, number, number]
    if (accel) v = [Math.sin(r(p)), Math.sin(r(q)), Math.cos(r(p)) * Math.cos(r(q))]
    else v = [p, q, 1]
    if (pitchOn === 'y') v = [v[1], v[0], v[2]]
    samples.push([t, ...v])
  }
  return { label, pace: 500, at: '2026-11-26T05:00:00Z', samples }
}

/** A session like the one TODO-JEFF asks for; `down` is the sign a chin-down move has on the pitch axis. */
function session(down: 1 | -1, accel = false, pitchOn: 'x' | 'y' = 'x') {
  const t = (label: string, ms: number, p: (t: number) => number, q?: (t: number) => number) => take(label, ms, p, q, accel, pitchOn)
  return [
    t('nod-down', 3000, bump(16 * down)), t('nod-down', 3000, bump(20 * down)),
    t('chin-up', 3000, bump(-12 * down)), t('chin-up', 3000, bump(-14 * down)),
    t('tilt', 3000, bump(2), bump(20)),
    t('slow-look', 5000, () => 0, t => 1.5 * Math.sin(t / 400)),
    t('still', 8000, t => 0.3 * Math.sin(t / 90)),
  ]
}

describe('IMU probe analysis', () => {
  it('finds the axes, sees that chin down reads negative, and sets thresholds under the recorded nods', () => {
    const a = analyze(session(-1))
    expect(a.units.units).toBe('deg')
    expect(a.config).toMatchObject({ pitchAxis: 'x', rollAxis: 'y', downSign: -1 })
    // 60 % of the smallest nod (16°) and chin lift (12°), as sampled
    expect(a.config.downDeg).toBeCloseTo(9.6, 0)
    expect(a.config.upDeg).toBeCloseTo(7.2, 0)
    expect(a.takes.every(r => r.ok)).toBe(true)
    expect(a.notes.at(-1)).toContain('All 7 takes behave as labelled')
    expect(a.rate).toBeCloseTo(50, 0)
  })

  it('recognises a gravity vector and pitch on the y axis', () => {
    const a = analyze(session(1, true, 'y'))
    expect(a.units.units).toBe('accel')
    expect(a.config).toMatchObject({ units: 'accel', pitchAxis: 'y', rollAxis: 'x', downSign: 1 })
    expect(a.takes.every(r => r.ok)).toBe(true)
  })

  it('says which takes go wrong under the old guess, and what is missing', () => {
    const s = session(-1)
    const old = analyze(s.slice(0, 2), IMU_GESTURE)
    expect(old.notes.join(' ')).toContain('Record a tilt')
    expect(old.notes.join(' ')).toContain('No "slow look" take yet')
    expect(guessUnits([]).why).toBe('not enough samples')
  })

  it('writes a CSV row per sample and a line to paste into IMU_GESTURE', () => {
    const s = session(1).slice(0, 1)
    const csv = toCsv(s).trim().split('\n')
    expect(csv[0]).toBe('take,label,pace,t_ms,x,y,z')
    expect(csv).toHaveLength(1 + s[0].samples.length)
    expect(csv[1]).toBe('1,nod-down,500,0,0,0,1')
    expect(configLine(IMU_GESTURE)).toBe("units: 'deg', pitchAxis: 'x', rollAxis: 'y', downSign: 1, downDeg: 12, upDeg: 8,")
    expect(sampleRate([])).toBe(0)
  })
})
