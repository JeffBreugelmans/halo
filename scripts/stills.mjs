#!/usr/bin/env node
/**
 * npm run stills -- <video> [seconds ...] [--cy 0.42] [--out stills]
 *
 * Pulls PNG stills out of a capture.html recording (or any edited cut) for the
 * Even Hub listing, the DoraHacks page and slides. For each time it writes:
 *   <out>/<name>-<t>s.png       the full frame
 *   <out>/<name>-<t>s-2x1.png   the widest 2:1 crop (the HUD's 576x288 shape),
 *                               centred at --cy (capture.html's HUD height,
 *                               0.42 by default) and kept inside the frame
 *
 * Without times it uses the film script's beats (see TODO-JEFF.md, "Screenshots"):
 * each is a few seconds after an item arrives, when its card should be open.
 * They are guesses until you have watched the take; pass your own.
 *
 * Needs ffmpeg on the PATH. Nothing is uploaded anywhere.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { basename, extname, join } from 'node:path'

/** Film script beats, in seconds from T0: arrival + time to turn and read the card. */
export const FILM_BEATS = [
  { t: 1, what: 'launch: Halo icon and slot status' },
  { t: 13, what: 'chat card: Philippe, summary and drafted replies' },
  { t: 45, what: 'events card: Confetti picks, keep / skip' },
  { t: 80, what: 'JB Proxie card: visitor question and draft' },
  { t: 95, what: 'focus mode: Sam held while he works ("focus · 1 held")' },
  { t: 101, what: 'urgent Spark alert breaks through focus mode' },
  { t: 114, what: 'Sam card after "warmer": the rewritten reply' },
  { t: 129, what: 'spark card: fine-tune result, start run 4?' },
  { t: 141, what: 'repo icon lights up: linked to Claude Code' },
  { t: 155, what: 'repo card: Claude Code asks to run a command' },
  { t: 220, what: 'chat follow-up: Philippe, second pair of glasses' },
]

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(name)
  if (i < 0) return fallback
  const v = args[i + 1]
  args.splice(i, 2)
  return v
}
const cy = Number(opt('--cy', '0.42'))
const out = opt('--out', 'stills')
const [video, ...times] = args

if (!video || !Number.isFinite(cy)) {
  console.log('usage: npm run stills -- <video> [seconds ...] [--cy 0.42] [--out stills]\n\ndefault times (film script):')
  for (const b of FILM_BEATS) console.log(`  ${String(b.t).padStart(4)} s  ${b.what}`)
  process.exit(video ? 1 : 0)
}

const ff = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' })
if (ff.error || ff.status !== 0) {
  console.error('stills: ffmpeg was not found on the PATH (install it, e.g. winget install ffmpeg or brew install ffmpeg)')
  process.exit(1)
}

const beats = times.length ? times.map(t => ({ t: Number(t), what: '' })) : FILM_BEATS
if (beats.some(b => !Number.isFinite(b.t) || b.t < 0)) {
  console.error('stills: times are seconds, like 13 or 44.5')
  process.exit(1)
}

mkdirSync(out, { recursive: true })
const name = basename(video, extname(video))
// The widest 2:1 rectangle that fits, centred on the HUD's height, clamped inside the frame.
const crop = `crop=w='trunc(min(iw\\,ih*2)/2)*2':h='trunc(min(iw\\,ih*2)/4)*2':x='(iw-ow)/2':y='clip(ih*${cy}-oh/2\\,0\\,ih-oh)'`
let failed = 0
for (const b of beats) {
  let ok = true
  const base = join(out, `${name}-${String(b.t).replace('.', '_')}s`)
  for (const [file, vf] of [[`${base}.png`, null], [`${base}-2x1.png`, crop]]) {
    const r = spawnSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y', '-ss', String(b.t), '-i', video, '-frames:v', '1',
      ...(vf ? ['-vf', vf] : []), file,
    ], { stdio: ['ignore', 'inherit', 'inherit'] })
    if (r.status !== 0 || !existsSync(file)) ok = false
  }
  if (!ok) { failed++; console.error(`${String(b.t).padStart(5)} s  no frame (past the end of the video?)`); continue }
  console.log(`${String(b.t).padStart(5)} s  ${base}.png, ${base}-2x1.png${b.what ? `  (${b.what})` : ''}`)
}
if (failed) {
  console.error(`stills: ${failed} time(s) gave no frame`)
  process.exit(1)
}
