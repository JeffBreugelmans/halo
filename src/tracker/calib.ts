/**
 * Multi-point SPAAM calibration (Tuceryan & Navab 2000), phase 4 proper.
 *
 * The glasses show a crosshair at several HUD pixels in turn. For each one the
 * user turns their head until the crosshair sits on the target on the laptop
 * screen and taps. Each tap gives a correspondence (head pose, HUD pixel,
 * world point). Levenberg–Marquardt then fits the HudModel numbers that make
 * projectToHud reproduce all the taps: aim yaw, pitch and the FOV.
 *
 * Roll is not fitted; the aim's roll stays 0. Calibration is about where the
 * display points, not its tilt (Jeff, 2026-11-28): a roll fitted from seven
 * taps mostly picked up how his head happened to be tilted, and tilted the
 * whole room on the HUD. The head's own roll still comes from the webcam.
 *
 * Why one target and moving crosshairs: the crosshair offsets force different
 * head rotations, and how far the head had to turn for a given pixel offset
 * is exactly what pins down the FOV. The eye offset is not fitted: with a
 * user sitting still it is nearly unobservable and only adds noise.
 *
 * Tapping a temple jerks the head, and the tap reaches the laptop ~100+ ms
 * later. So a sample uses the mean pose from a window BEFORE the tap arrived
 * (PoseHistory.around), not the pose at arrival.
 */
import { GLYPH, LINE_H, SCREEN_W, composeFrame, layoutFrame, rowY, textWidth, type HudItem } from '../shared/hud'
import { eulerFromRotation, rotationFromEuler, type Pose, type Vec3 } from '../shared/math'
import { projectToHud, type HudModel } from './geometry'

export interface CalibSample { pose: Pose; hud: { x: number; y: number }; target: Vec3 }

export interface CalibResult {
  aim: HudModel['aim']
  hfovDeg: number
  /** RMS reprojection error over all samples, HUD px. */
  rmsPx: number
  /** Per-sample error, HUD px. */
  errors: number[]
  iterations: number
}

/** Crosshair positions, as HUD rows/x. Row 9 is the status row, so rows 1..8. */
export const CALIB_POINTS: HudItem[] = [
  { x: SCREEN_W / 2, y: rowY(5), text: GLYPH.diamond },
  { x: 90, y: rowY(5), text: GLYPH.diamond },
  { x: SCREEN_W - 90, y: rowY(5), text: GLYPH.diamond },
  { x: SCREEN_W / 2, y: rowY(1), text: GLYPH.diamond },
  { x: SCREEN_W / 2, y: rowY(8), text: GLYPH.diamond },
  { x: 140, y: rowY(2), text: GLYPH.diamond },
  { x: SCREEN_W - 140, y: rowY(7), text: GLYPH.diamond },
]

/**
 * Where a lone glyph really lands once composeFrame has snapped it to 5 px
 * spaces: the centre of its cell. Calibrating against the requested x would
 * build the snapping error into the fit.
 */
export function glyphCentre(item: HudItem): { x: number; y: number } {
  const g = layoutFrame(composeFrame([item])).find(l => l.ch === item.text)
  if (!g) return { x: item.x, y: item.y }
  return { x: g.x + textWidth(item.text) / 2, y: g.y + LINE_H / 2 }
}

// ── Solver ──────────────────────────────────────────────────────────────────

type Params = [number, number, number, number] // yaw, pitch, roll, hfov

const model = (base: HudModel, p: Params): HudModel => ({
  ...base, aim: { yaw: p[0], pitch: p[1], roll: p[2] }, hfovDeg: p[3],
})

function residuals(samples: CalibSample[], base: HudModel, p: Params): number[] {
  const m = model(base, p)
  const r: number[] = []
  for (const s of samples) {
    const h = projectToHud(s.pose, m, s.target)
    if (!h) r.push(1e4, 1e4)
    else r.push(h.x - s.hud.x, h.y - s.hud.y)
  }
  return r
}

/** Solve A x = b for a small dense system (Gaussian elimination, partial pivoting). */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let piv = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r
    if (Math.abs(M[piv][c]) < 1e-12) return null
    ;[M[c], M[piv]] = [M[piv], M[c]]
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  const x = new Array(n).fill(0)
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n]
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]
    x[r] = s / M[r][r]
  }
  return x
}

const sumSq = (r: number[]) => r.reduce((s, v) => s + v * v, 0)

/**
 * Fit the aim's yaw and pitch (+ the FOV from two samples on) to the taps.
 * Roll stays 0 (see the top of this file), whatever the starting aim had.
 * 1 sample: yaw, pitch only (same as the one-point aim).
 */
export function solveCalibration(samples: CalibSample[], init: HudModel): CalibResult {
  const free = samples.length >= 2 ? [0, 1, 3] : [0, 1]
  let p: Params = [init.aim.yaw, init.aim.pitch, 0, init.hfovDeg]
  let r = residuals(samples, init, p)
  let cost = sumSq(r)
  let lambda = 1e-3
  let it = 0
  for (; it < 100 && samples.length; it++) {
    // Numerical Jacobian over the free parameters (degrees).
    const J: number[][] = r.map(() => new Array(free.length).fill(0))
    free.forEach((k, c) => {
      const h = 1e-4
      const pp = [...p] as Params; pp[k] += h
      const pm = [...p] as Params; pm[k] -= h
      const rp = residuals(samples, init, pp), rm = residuals(samples, init, pm)
      rp.forEach((_, i) => { J[i][c] = (rp[i] - rm[i]) / (2 * h) })
    })
    const JtJ = free.map((_, a) => free.map((_, b) => J.reduce((s, row) => s + row[a] * row[b], 0)))
    const Jtr = free.map((_, a) => J.reduce((s, row, i) => s + row[a] * r[i], 0))
    let improved = false
    for (let tries = 0; tries < 10 && !improved; tries++) {
      const A = JtJ.map((row, a) => row.map((v, b) => (a === b ? v * (1 + lambda) + 1e-9 : v)))
      const step = solve(A, Jtr.map(v => -v))
      if (!step) { lambda *= 10; continue }
      const cand = [...p] as Params
      free.forEach((k, c) => { cand[k] += step[c] })
      cand[3] = Math.max(5, Math.min(90, cand[3]))
      const rc = residuals(samples, init, cand)
      const cc = sumSq(rc)
      if (cc < cost) {
        const small = Math.max(...step.map(Math.abs)) < 1e-6
        p = cand; r = rc; cost = cc; lambda = Math.max(1e-7, lambda / 10); improved = true
        if (small) it = 100
      } else {
        lambda *= 10
      }
    }
    if (!improved) break
  }
  const errors = samples.map((_, i) => Math.hypot(r[2 * i], r[2 * i + 1]))
  return {
    aim: { yaw: p[0], pitch: p[1], roll: p[2] },
    hfovDeg: p[3],
    rmsPx: samples.length ? Math.sqrt(cost / samples.length) : 0,
    errors,
    iterations: it,
  }
}

/**
 * Above this RMS the fit counts as a failed calibration. 40 px is about 1.8° at
 * a 25° FOV (f ≈ 1300 px). Simulated with ±4 px tap error over 29 seeds:
 * - Uniform pose jitter of ±1° gives at most 24 px; ±1.5° gives at most 37 px.
 * - Taps made without moving the head give about 146 px.
 * Re-check once real taps have been measured.
 */
export const MAX_RMS_PX = 40
/** A fitted FOV outside this range means the taps did not constrain it. */
export const FOV_RANGE = [12, 45] as const

/**
 * Whether a fit is good enough to replace the current aim and FOV, and if not,
 * why not. Catches:
 * - Taps made without turning the head: the FOV is unobservable, and the
 *   solver either stays put or runs off to a bound.
 * - A bad tap or a sign error: large residuals.
 */
export function judgeCalibration(r: CalibResult): { ok: true } | { ok: false; reason: string } {
  const finite = [r.aim.yaw, r.aim.pitch, r.aim.roll, r.hfovDeg, r.rmsPx].every(Number.isFinite)
  if (!finite) return { ok: false, reason: 'fit failed' }
  if (r.rmsPx > MAX_RMS_PX) return { ok: false, reason: `error too large (${r.rmsPx.toFixed(0)} px)` }
  if (r.hfovDeg < FOV_RANGE[0] || r.hfovDeg > FOV_RANGE[1]) return { ok: false, reason: `FOV ${r.hfovDeg.toFixed(0)}° is implausible` }
  return { ok: true }
}

// ── Pose history ────────────────────────────────────────────────────────────

/** Recent poses with timestamps, for picking the pose from before a tap. */
export class PoseHistory {
  private buf: { t: number; pose: Pose }[] = []
  constructor(private keepMs = 3000) {}

  push(t: number, pose: Pose) {
    this.buf.push({ t, pose })
    while (this.buf.length && t - this.buf[0].t > this.keepMs) this.buf.shift()
  }

  /**
   * Mean pose over [t - fromMs, t - toMs]. Euler-averaged, which is fine for
   * the few degrees of spread in a held pose.
   *
   * With an empty window (camera hiccup), falls back to the newest pose before
   * the window end, but only if it is at most maxStaleMs old. Otherwise null:
   * - Without the age limit, a tap long after the face was lost would calibrate
   *   against a pose from whenever tracking stopped.
   * - Poses newer than the window end are never used; those are the tap jerk
   *   the window exists to avoid.
   */
  around(t: number, fromMs = 600, toMs = 250, maxStaleMs = 1000): Pose | null {
    const win = this.buf.filter(b => b.t >= t - fromMs && b.t <= t - toMs)
    if (!win.length) {
      const before = this.buf.filter(b => b.t <= t - toMs && b.t >= t - maxStaleMs)
      return before.length ? before[before.length - 1].pose : null
    }
    const e = { yaw: 0, pitch: 0, roll: 0 }
    const tr: Vec3 = [0, 0, 0]
    for (const { pose } of win) {
      const a = eulerFromRotation(pose.R)
      e.yaw += a.yaw; e.pitch += a.pitch; e.roll += a.roll
      for (let i = 0; i < 3; i++) tr[i] += pose.t[i]
    }
    const n = win.length
    return {
      R: rotationFromEuler({ yaw: e.yaw / n, pitch: e.pitch / n, roll: e.roll / n }),
      t: [tr[0] / n, tr[1] / n, tr[2] / n],
    }
  }

  clear() { this.buf = [] }
}
