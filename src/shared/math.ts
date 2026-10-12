/**
 * Small 3D maths and the coordinate conventions every other module relies on.
 *
 * FRAMES (all right-handed, all in centimetres):
 *
 *  C  MediaPipe's camera frame (OpenGL style). x = image right, y = up,
 *     +z points AWAY from the user (the camera looks down -z, so the face sits
 *     at negative z). The raw webcam image is unmirrored, so image right is
 *     the USER'S LEFT.
 *
 *  S  Screen frame, the one we reason in. Origin at the webcam, x = screen
 *     right as the user sees it, y = up, +z = out of the screen toward the
 *     user. The built-in webcam sits in the lid, so the display surface is
 *     (approximately) the plane z = 0. S = D·C with D = diag(-1, 1, -1).
 *
 *  F  MediaPipe's canonical face frame: y up, +z out through the nose, so a
 *     face looking straight at the camera has F aligned with C.
 *
 *  H  Head frame: x = the user's right, y = up, forward = -z (OpenGL camera
 *     style, so the HUD can be treated as a pinhole camera looking down -z).
 *     H = F rotated 180° about y, i.e. the same D again. Looking straight at
 *     the screen gives R_SH = identity.
 *
 * ANGLES (degrees, user-facing): yaw + = turn right, pitch + = look up,
 * roll + = right ear down (same sign as the G2 IMU roll in the headgames repo,
 * so the two can be fused later). Internally R = Ry(-yaw)·Rx(pitch)·Rz(-roll).
 */

export type Vec3 = [number, number, number]
/** 3x3 rotation, row-major. */
export type Mat3 = [number, number, number, number, number, number, number, number, number]

export const DEG = Math.PI / 180

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const norm = (a: Vec3): number => Math.hypot(a[0], a[1], a[2])
export const normalize = (a: Vec3): Vec3 => scale(a, 1 / (norm(a) || 1))
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]

export function mul(a: Mat3, b: Mat3): Mat3 {
  const r = new Array(9).fill(0) as Mat3
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]
  return r
}

export const transpose = (m: Mat3): Mat3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]

export const apply = (m: Mat3, v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
]

export function rotX(a: number): Mat3 {
  const c = Math.cos(a), s = Math.sin(a)
  return [1, 0, 0, 0, c, -s, 0, s, c]
}
export function rotY(a: number): Mat3 {
  const c = Math.cos(a), s = Math.sin(a)
  return [c, 0, s, 0, 1, 0, -s, 0, c]
}
export function rotZ(a: number): Mat3 {
  const c = Math.cos(a), s = Math.sin(a)
  return [c, -s, 0, s, c, 0, 0, 0, 1]
}

export interface Euler { yaw: number; pitch: number; roll: number }

export function rotationFromEuler(e: Euler): Mat3 {
  return mul(mul(rotY(-e.yaw * DEG), rotX(e.pitch * DEG)), rotZ(-e.roll * DEG))
}

/** Inverse of rotationFromEuler, for R = Ry(ψ)Rx(θ)Rz(φ). */
export function eulerFromRotation(m: Mat3): Euler {
  const pitch = Math.asin(Math.max(-1, Math.min(1, -m[5])))
  const psi = Math.atan2(m[2], m[8])
  const phi = Math.atan2(m[3], m[4])
  return { yaw: -psi / DEG, pitch: pitch / DEG, roll: -phi / DEG }
}

/** Unit direction for a yaw/pitch (degrees), forward = -z. */
export function dirFromYawPitch(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch * DEG)
  return [Math.sin(yaw * DEG) * cp, Math.sin(pitch * DEG), -Math.cos(yaw * DEG) * cp]
}

export function yawPitchFromDir(d: Vec3): { yaw: number; pitch: number } {
  const n = normalize(d)
  return { yaw: Math.atan2(n[0], -n[2]) / DEG, pitch: Math.asin(n[1]) / DEG }
}

export const FORWARD: Vec3 = [0, 0, -1]

/** Head pose in the screen frame: R maps head-frame vectors into S, t is the head origin in S (cm). */
export interface Pose { R: Mat3; t: Vec3 }

/** Gram-Schmidt on the columns, so a matrix with a little scale or shear becomes a clean rotation. */
export function orthonormalize(m: Mat3): Mat3 {
  const c0 = normalize([m[0], m[3], m[6]])
  let c1: Vec3 = [m[1], m[4], m[7]]
  c1 = normalize(sub(c1, scale(c0, dot(c0, c1))))
  const c2 = cross(c0, c1)
  return [c0[0], c1[0], c2[0], c0[1], c1[1], c2[1], c0[2], c1[2], c2[2]]
}

/**
 * MediaPipe's facialTransformationMatrixes[i].data → head pose in S.
 *
 * The flat 16 values are documented loosely, so the layout is detected rather
 * than assumed: for an affine 4x4 the bottom row is (0,0,0,1), so the
 * translation z (tens of cm) sits at [14] when column-major and at [11] when
 * row-major, and the other slot is ~0.
 *
 * depthScale corrects distance only. MediaPipe assumes a camera focal length;
 * if the real one differs, the solved depth scales by f_true / f_assumed while
 * x and y stay right (x/z is fixed by the image, and the face's apparent size
 * fixes z/f). Sit at a tape-measured distance and set depthScale so z matches.
 */
export function poseFromMediaPipe(data: ArrayLike<number>, depthScale = 1): Pose {
  const colMajor = Math.abs(data[14]) >= Math.abs(data[11])
  const at = (i: number, j: number) => (colMajor ? data[j * 4 + i] : data[i * 4 + j])
  const rC: Mat3 = orthonormalize([
    at(0, 0), at(0, 1), at(0, 2),
    at(1, 0), at(1, 1), at(1, 2),
    at(2, 0), at(2, 1), at(2, 2),
  ])
  // R_SH = D · R_CF · D  →  element (i,j) gets sign d_i·d_j with d = (-1, 1, -1).
  const d = [-1, 1, -1]
  const R = rC.map((v, k) => v * d[Math.floor(k / 3)] * d[k % 3]) as Mat3
  const t: Vec3 = [-at(0, 3), at(1, 3), -at(2, 3) * depthScale]
  return { R, t }
}
