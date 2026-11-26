/**
 * The IMU probe's maths, kept pure so it is tested: labelled takes in, a
 * readable verdict and a suggested IMU_GESTURE config out.
 *
 * A take is a few seconds of raw samples recorded while Jeff did one labelled
 * thing (nod down, chin up, a quick shake, a slow look, a tilt, walking,
 * sitting still). From those it works out, in this order:
 *   1. the units: an accelerometer's gravity vector keeps the same length
 *      whatever the head does (about 1 g or 9.8 m/s²); angles don't;
 *   2. which axis is pitch (moves most in the nods) and which is roll (moves
 *      most in the tilts);
 *   3. which way is down (the first move of a nod-down take);
 *   4. thresholds: 60 % of the smallest nod and chin lift recorded;
 * then replays every take through the detector with that config, so a take
 * that should fire and doesn't (or shouldn't and does) shows up.
 */
import { IMU_GESTURE, imuAngles, replayTake, type ImuAxis, type ImuGesture, type ImuGestureConfig, type ImuSample } from '../tracker/imuGesture.ts'

/** What to do for a take, how long to record, and what the detector should say. */
export interface Label { id: string; text: string; ms: number; expect: ImuGesture | null }

export const LABELS: Label[] = [
  { id: 'nod-down', text: 'nod down once (yes)', ms: 3000, expect: 'down' },
  { id: 'chin-up', text: 'lift your chin once (no)', ms: 3000, expect: 'up' },
  { id: 'quick-shake', text: 'quick head shake', ms: 3000, expect: null },
  { id: 'slow-look', text: 'slow look left, then right', ms: 5000, expect: null },
  { id: 'tilt', text: 'tilt your head, ear to shoulder', ms: 3000, expect: null },
  { id: 'look-down', text: 'look down at the keyboard and stay', ms: 5000, expect: null },
  { id: 'walking', text: 'walk around', ms: 10000, expect: null },
  { id: 'still', text: 'sit still', ms: 8000, expect: null },
]

/** One recorded take. Samples are [ms since the take started, x, y, z], as the SDK sent them. */
export interface Take { label: string; pace: number; at: string; samples: [number, number, number, number][] }

const AXES: ImuAxis[] = ['x', 'y', 'z']
const toSamples = (t: Take): ImuSample[] => t.samples.map(([ms, x, y, z]) => ({ t: ms, x, y, z }))
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0 }
const round1 = (v: number) => Math.round(v * 10) / 10

export function toCsv(takes: Take[]): string {
  const rows = ['take,label,pace,t_ms,x,y,z']
  takes.forEach((t, i) => { for (const [ms, x, y, z] of t.samples) rows.push(`${i + 1},${t.label},${t.pace},${ms},${x},${y},${z}`) })
  return rows.join('\n') + '\n'
}

/** Samples per second over all takes. */
export function sampleRate(takes: Take[]): number {
  let n = 0, ms = 0
  for (const t of takes) if (t.samples.length > 1) { n += t.samples.length - 1; ms += t.samples.at(-1)![0] - t.samples[0][0] }
  return ms > 0 ? (n * 1000) / ms : 0
}

/** 'accel' when the vector's length hardly changes and sits near 1 g or 9.8; else 'deg'. */
export function guessUnits(takes: Take[]): { units: 'deg' | 'accel'; why: string } {
  const len = takes.flatMap(t => t.samples.map(([, x, y, z]) => Math.hypot(x, y, z)))
  if (len.length < 10) return { units: IMU_GESTURE.units, why: 'not enough samples' }
  const mean = len.reduce((a, b) => a + b, 0) / len.length
  const sd = Math.sqrt(len.reduce((a, b) => a + (b - mean) ** 2, 0) / len.length)
  const gravity = (mean > 0.8 && mean < 1.25) || (mean > 8 && mean < 11.5)
  return sd / mean < 0.12 && gravity
    ? { units: 'accel', why: `|x,y,z| stays near ${round1(mean)} (±${round1(sd)}): a gravity vector` }
    : { units: 'deg', why: `|x,y,z| varies (${round1(mean)} ± ${round1(sd)}): not a gravity vector, read as angles` }
}

/** The axis whose value spans the most in these takes. */
function busiestAxis(takes: Take[], not?: ImuAxis): ImuAxis | null {
  if (!takes.length) return null
  const span = (a: ImuAxis) => median(takes.map(t => {
    const v = t.samples.map(s => s[AXES.indexOf(a) + 1])
    return Math.max(...v) - Math.min(...v)
  }))
  return AXES.filter(a => a !== not).reduce((best, a) => (span(a) > span(best) ? a : best), AXES.filter(a => a !== not)[0])
}

/** +1 if the nod-down takes first move the pitch value up, -1 if down. */
function firstMoveSign(takes: Take[], cfg: ImuGestureConfig): 1 | -1 | null {
  const votes = takes.map(t => {
    const p = toSamples(t).map(s => imuAngles(s, { ...cfg, downSign: 1 }).pitch)
    const rest = median(p.slice(0, Math.min(10, p.length)))
    const big = Math.max(...p.map(v => Math.abs(v - rest)))
    const first = p.find(v => Math.abs(v - rest) > 0.4 * big)
    return first === undefined || big === 0 ? 0 : Math.sign(first - rest)
  })
  const sum = votes.reduce((a, b) => a + b, 0)
  return sum > 0 ? 1 : sum < 0 ? -1 : null
}

export interface TakeResult { take: number; label: string; expect: ImuGesture | null; fired: ImuGesture[]; ok: boolean; maxDown: number; maxUp: number; maxRoll: number }

export interface Analysis {
  rate: number
  units: { units: 'deg' | 'accel'; why: string }
  config: ImuGestureConfig
  notes: string[]
  takes: TakeResult[]
}

/** Replay takes through the detector and say which went as their label expects. */
export function check(takes: Take[], cfg: ImuGestureConfig): TakeResult[] {
  return takes.map((t, i) => {
    const expect = LABELS.find(l => l.id === t.label)?.expect ?? null
    const r = replayTake(toSamples(t), cfg)
    const ok = expect ? r.fired.length === 1 && r.fired[0] === expect : r.fired.length === 0
    return { take: i + 1, label: t.label, expect, fired: r.fired, ok, maxDown: round1(r.maxDown), maxUp: round1(r.maxUp), maxRoll: round1(r.maxRoll) }
  })
}

export function analyze(takes: Take[], base: ImuGestureConfig = IMU_GESTURE): Analysis {
  const notes: string[] = []
  const of = (id: string) => takes.filter(t => t.label === id)
  const units = guessUnits(takes)
  const cfg: ImuGestureConfig = { ...base, units: units.units }

  const nods = [...of('nod-down'), ...of('chin-up')]
  const pitch = busiestAxis(nods)
  if (pitch) cfg.pitchAxis = pitch
  else notes.push('Record a few nods to find the pitch axis.')
  const roll = busiestAxis(of('tilt'), cfg.pitchAxis)
  if (roll) cfg.rollAxis = roll
  else notes.push('Record a tilt to find the roll axis.')
  if (cfg.pitchAxis === cfg.rollAxis) notes.push('Pitch and roll came out as the same axis: record clearer nods and tilts.')

  const sign = firstMoveSign(of('nod-down'), cfg)
  if (sign) cfg.downSign = sign
  else notes.push('Could not tell which way is down: record a few "nod down" takes.')

  // Peaks in degrees with the axes and sign settled, then thresholds below the smallest.
  const peak = (id: string, k: 'maxDown' | 'maxUp') => of(id).map(t => replayTake(toSamples(t), cfg)[k])
  const downs = peak('nod-down', 'maxDown'), ups = peak('chin-up', 'maxUp')
  if (downs.length) cfg.downDeg = Math.max(6, round1(0.6 * Math.min(...downs)))
  if (ups.length) cfg.upDeg = Math.max(4, round1(0.6 * Math.min(...ups)))
  if (downs.length && ups.length && cfg.downDeg < cfg.upDeg) notes.push('Your nods are smaller than your chin lifts, so a send now needs less than a dismiss. Consider nodding more deliberately.')

  const results = check(takes, cfg)
  const bad = results.filter(r => !r.ok)
  notes.push(bad.length ? `${bad.length} of ${results.length} takes went wrong with this config: ${bad.map(b => `#${b.take} ${b.label}`).join(', ')}.` : `All ${results.length} takes behave as labelled with this config.`)
  if (!of('slow-look').length) notes.push('No "slow look" take yet: it is the one that proves a look left or right stays silent.')
  return { rate: round1(sampleRate(takes)), units, config: cfg, notes, takes: results }
}

/** The config as a line to paste into IMU_GESTURE (src/tracker/imuGesture.ts). */
export function configLine(c: ImuGestureConfig): string {
  return `units: '${c.units}', pitchAxis: '${c.pitchAxis}', rollAxis: '${c.rollAxis}', downSign: ${c.downSign}, downDeg: ${c.downDeg}, upDeg: ${c.upDeg},`
}
