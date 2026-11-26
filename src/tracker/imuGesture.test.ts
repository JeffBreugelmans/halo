import { describe, expect, it } from 'vitest'
import { IMU_GESTURE, ImuGestures, imuAngles, replayTake, type ImuSample } from './imuGesture'

/** 50 Hz samples: pitch (x) and roll (y) in degrees as functions of time (ms). */
function take(ms: number, pitch: (t: number) => number, roll: (t: number) => number = () => 0, z = 1): ImuSample[] {
  const out: ImuSample[] = []
  for (let t = 0; t <= ms; t += 20) out.push({ t, x: pitch(t), y: roll(t), z })
  return out
}
/** Rest, then out to `deg` and back, the whole excursion lasting `dur` ms, starting at 500 ms. */
const bump = (deg: number, dur = 500, at = 500) => (t: number) =>
  t < at || t > at + dur ? 0 : deg * Math.sin((Math.PI * (t - at)) / dur)
const fired = (s: ImuSample[]) => replayTake(s).fired

describe('glasses IMU gestures', () => {
  it('reads a deliberate nod down as down and a chin lift as up', () => {
    expect(fired(take(2000, bump(15)))).toEqual(['down'])
    expect(fired(take(2000, bump(-10)))).toEqual(['up'])
  })

  it('only the first direction counts: the rebound after a nod is not a chin lift', () => {
    // Down 15°, then overshoot up 9° on the way back.
    const p = (t: number) => (t < 500 ? 0 : t < 900 ? 15 * Math.sin((Math.PI * (t - 500)) / 400) : t < 1300 ? -9 * Math.sin((Math.PI * (t - 900)) / 400) : 0)
    expect(fired(take(2500, p))).toEqual(['down'])
  })

  it('a send needs a deliberate nod; a small dip or a bump is nothing', () => {
    expect(fired(take(2000, bump(9)))).toEqual([]) // 9° is past upDeg but short of downDeg
    expect(fired(take(2000, bump(15, 60)))).toEqual([]) // 60 ms: a bump
  })

  it('a slow look down, a tilt, a quick shake and walking are not gestures', () => {
    // Look down at the keyboard and stay there.
    expect(fired(take(4000, t => Math.min(20, Math.max(0, (t - 500) / 50))))).toEqual([])
    // Tilt (roll) with a little pitch.
    expect(fired(take(2000, bump(13), bump(18)))).toEqual([])
    // Quick shake: roll wobbles both ways, pitch barely moves.
    expect(fired(take(2000, bump(2, 600), t => 15 * Math.sin(t / 60)))).toEqual([])
    // Walking: a steady 2.5° bob.
    expect(fired(take(6000, t => 2.5 * Math.sin(t / 150)))).toEqual([])
  })

  it('follows a slow change of posture, then still reads a nod from there', () => {
    const lean = (t: number) => (t < 3000 ? t / 300 : 10) // drifts to 10° over 3 s
    expect(fired(take(6000, t => lean(t) + bump(15, 500, 4500)(t)))).toEqual(['down'])
  })

  it('downSign flips which way is down', () => {
    expect(replayTake(take(2000, bump(-15)), { ...IMU_GESTURE, downSign: -1 }).fired).toEqual(['down'])
  })

  it('works on a gravity vector too (units: accel)', () => {
    const cfg = { ...IMU_GESTURE, units: 'accel' as const }
    const r = (deg: number) => (deg * Math.PI) / 180
    const s = take(2000, bump(15)).map(p => ({ ...p, x: Math.sin(r(p.x)), y: 0, z: Math.cos(r(p.x)) }))
    expect(imuAngles({ t: 0, x: Math.sin(r(20)), y: 0, z: Math.cos(r(20)) }, cfg).pitch).toBeCloseTo(20)
    expect(replayTake(s, cfg).fired).toEqual(['down'])
  })

  it('stays quiet for the cooldown, then fires again', () => {
    const g = new ImuGestures()
    const two = take(4000, t => bump(15)(t) + bump(-10, 500, 2500)(t))
    expect(two.map(s => g.push(s)).filter(Boolean)).toEqual(['down', 'up'])
  })
})
