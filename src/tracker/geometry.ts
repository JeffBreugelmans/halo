/**
 * Where the monitor is in the screen frame S (see shared/math.ts), and where
 * the HUD would draw a world point given a head pose.
 *
 * Monitor model: the webcam is centred above the display area, in the same
 * plane (true for a laptop lid). So one measured number — the visible
 * display width in cm — plus the camera's height above the top edge places
 * every pixel of the screen in S.
 */
import {
  FORWARD, apply, add, sub, transpose, rotationFromEuler, mul, normalize,
  yawPitchFromDir, type Mat3, type Pose, type Vec3,
} from '../shared/math'
import { SCREEN_H, SCREEN_W } from '../shared/hud'

export interface ScreenSetup {
  /** Visible display width, cm (measure the lit area, not the bezel). */
  widthCm: number
  /** Webcam lens centre to the top edge of the lit area, cm. */
  cameraAboveTopCm: number
  /** Screen size in CSS px (window.screen.width/height). */
  pxW: number
  pxH: number
}

export const heightCm = (s: ScreenSetup) => (s.widthCm * s.pxH) / s.pxW

/** Screen pixel (CSS px, origin top-left of the screen) → point in S. */
export function screenPoint(s: ScreenSetup, sx: number, sy: number): Vec3 {
  return [
    (sx / s.pxW - 0.5) * s.widthCm,
    -s.cameraAboveTopCm - (sy / s.pxH) * heightCm(s),
    0,
  ]
}

/** Point on the screen plane in S → screen pixel. */
export function screenPixel(s: ScreenSetup, p: Vec3): { sx: number; sy: number } {
  return {
    sx: (p[0] / s.widthCm + 0.5) * s.pxW,
    sy: ((-s.cameraAboveTopCm - p[1]) / heightCm(s)) * s.pxH,
  }
}

/** Where a ray hits the screen plane z = 0, or null if it points away. */
export function hitScreenPlane(origin: Vec3, dir: Vec3): Vec3 | null {
  if (dir[2] >= -1e-6 || origin[2] <= 0) return null
  const k = -origin[2] / dir[2]
  return add(origin, [dir[0] * k, dir[1] * k, dir[2] * k])
}

/** The four display corners pushed `outsetCm` diagonally outward: TL, TR, BR, BL. */
export function cornerAnchors(s: ScreenSetup, outsetCm: number): Vec3[] {
  const tl = screenPoint(s, 0, 0)
  const br = screenPoint(s, s.pxW, s.pxH)
  const o = outsetCm
  return [
    [tl[0] - o, tl[1] + o, 0],
    [br[0] + o, tl[1] + o, 0],
    [br[0] + o, br[1] - o, 0],
    [tl[0] - o, br[1] - o, 0],
  ]
}

/** Points along the display edge, every `stepCm`, for a dotted outline. */
export function outlinePoints(s: ScreenSetup, stepCm: number): Vec3[] {
  const tl = screenPoint(s, 0, 0)
  const br = screenPoint(s, s.pxW, s.pxH)
  const pts: Vec3[] = []
  const nx = Math.max(1, Math.round((br[0] - tl[0]) / stepCm))
  const ny = Math.max(1, Math.round((tl[1] - br[1]) / stepCm))
  for (let i = 0; i <= nx; i++) {
    const x = tl[0] + ((br[0] - tl[0]) * i) / nx
    pts.push([x, tl[1], 0], [x, br[1], 0])
  }
  for (let j = 1; j < ny; j++) {
    const y = tl[1] + ((br[1] - tl[1]) * j) / ny
    pts.push([tl[0], y, 0], [br[0], y, 0])
  }
  return pts
}

// ── HUD model ───────────────────────────────────────────────────────────────

/**
 * The glasses display treated as a pinhole camera rigidly attached to the
 * head. Phase 3 uses guesses (FOV from spec, no offsets); phase 4's
 * alignment calibration fits these numbers instead.
 */
export interface HudModel {
  /** Horizontal field of view of the 576 px display, degrees. */
  hfovDeg: number
  /** Rotation from the tracked head frame to the display's optical axis (from aim or calibration). */
  aim: { yaw: number; pitch: number; roll: number }
  /** Eye position in the head frame, cm. MediaPipe's face origin is not the eye. */
  eyeOffset: Vec3
}

export const focalPx = (m: HudModel) => SCREEN_W / 2 / Math.tan((m.hfovDeg / 2) * (Math.PI / 180))

/** Display orientation in S: head rotation followed by the fixed aim offset. */
export function displayRotation(pose: Pose, m: HudModel): Mat3 {
  return mul(pose.R, rotationFromEuler(m.aim))
}

export function eyePosition(pose: Pose, m: HudModel): Vec3 {
  return add(pose.t, apply(pose.R, m.eyeOffset))
}

/** Where the display's centre ray points, in S. */
export function displayForward(pose: Pose, m: HudModel): Vec3 {
  return apply(displayRotation(pose, m), FORWARD)
}

/** World point in S → the display's own frame (x right, y up, looking down -z), cm. */
export function toDisplay(pose: Pose, m: HudModel, p: Vec3): Vec3 {
  return apply(transpose(displayRotation(pose, m)), sub(p, eyePosition(pose, m)))
}

/** World point in S → HUD pixel, or null if behind the viewer. May be off-display. */
export function projectToHud(pose: Pose, m: HudModel, p: Vec3): { x: number; y: number } | null {
  const local = toDisplay(pose, m, p)
  if (local[2] >= -1e-3) return null
  const f = focalPx(m)
  return {
    x: SCREEN_W / 2 + (f * local[0]) / -local[2],
    y: SCREEN_H / 2 - (f * local[1]) / -local[2],
  }
}

/** HUD pixel → world ray (origin at the eye, unit direction) in S. Inverse of projectToHud. */
export function hudRay(pose: Pose, m: HudModel, x: number, y: number): { origin: Vec3; dir: Vec3 } {
  const f = focalPx(m)
  const local: Vec3 = [(x - SCREEN_W / 2) / f, -(y - SCREEN_H / 2) / f, -1]
  return { origin: eyePosition(pose, m), dir: normalize(apply(displayRotation(pose, m), local)) }
}

/**
 * Where the HUD's four corners land on the screen plane z = 0 (TL, TR, BR, BL),
 * i.e. the patch of "wall" the display currently covers. A corner whose ray
 * misses the plane is null.
 */
export function hudFootprint(pose: Pose, m: HudModel, bottom = SCREEN_H): (Vec3 | null)[] {
  return ([[0, 0], [SCREEN_W, 0], [SCREEN_W, bottom], [0, bottom]] as const).map(([x, y]) => {
    const r = hudRay(pose, m, x, y)
    return hitScreenPlane(r.origin, r.dir)
  })
}

/**
 * One-point aim: the aim offset that makes the display centre ray pass
 * through `target`, for the current head pose. This is SPAAM with a single
 * correspondence — it fixes rotation but cannot measure FOV.
 */
export function aimAt(pose: Pose, m: HudModel, target: Vec3): HudModel['aim'] {
  const inHead = apply(transpose(pose.R), normalize(sub(target, eyePosition(pose, m))))
  return { ...yawPitchFromDir(inHead), roll: 0 }
}

/**
 * A head pose at `t` (no roll) whose HUD pixel (x, y) looks straight at the
 * world point `target`. The preview's sim head uses it so the point the
 * mouse is on is where Halo's open box sits (the sight point), whatever the
 * aim offset and sight line are. A few fixed-point steps on yaw and pitch.
 */
export function poseLookingAt(target: Vec3, t: Vec3, m: HudModel, x: number, y: number): Pose {
  let { yaw, pitch } = yawPitchFromDir(normalize(sub(target, t)))
  let pose: Pose = { R: rotationFromEuler({ yaw, pitch, roll: 0 }), t }
  for (let i = 0; i < 6; i++) {
    const ray = hudRay(pose, m, x, y)
    const now = yawPitchFromDir(ray.dir)
    const want = yawPitchFromDir(normalize(sub(target, ray.origin)))
    const dy = want.yaw - now.yaw, dp = want.pitch - now.pitch
    if (Math.abs(dy) < 1e-4 && Math.abs(dp) < 1e-4) break
    yaw += dy; pitch += dp
    pose = { R: rotationFromEuler({ yaw, pitch, roll: 0 }), t }
  }
  return pose
}
