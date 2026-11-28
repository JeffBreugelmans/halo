/**
 * Halo settings and actions the phone page (glasses.html, in the Even App) can
 * reach, so the laptop's tracker page can stay in a background tab while you
 * work (Jeff, 2026-11-27: "the halo page is quite overwhelming").
 *
 * The tracker owns the settings (localStorage). It sends the phone the current
 * values ({ t: 'controls' }) whenever they change, and applies the phone's
 * changes ({ t: 'setControl' }, { t: 'controlAction' }) through the same code
 * as its side panel, so both stay in step. Only the keys below can be set
 * this way, and every value is checked here first.
 */

/** On / off settings (tracker Settings keys). */
export const CONTROL_BOOLS = ['haloRingOnly', 'haloFocus', 'haloHands', 'haloCornerIcon', 'status'] as const
/** Number settings, with the range and step the phone's − / + buttons use. */
export const CONTROL_NUMS = {
  haloBoxDeg: { min: 1, max: 15, step: 0.2, unit: '°' },
  haloHoldMs: { min: 0, max: 3000, step: 100, unit: ' ms' },
} as const
/** halo: switch the laptop to Halo; arrange: start or finish arranging; setup: run setup again; resetIcons: default icon positions. */
export const CONTROL_ACTIONS = ['halo', 'arrange', 'setup', 'resetIcons'] as const

export type ControlBool = (typeof CONTROL_BOOLS)[number]
export type ControlNum = keyof typeof CONTROL_NUMS
export type ControlKey = ControlBool | ControlNum
export type ControlAction = (typeof CONTROL_ACTIONS)[number]

/** What the phone shows: the values plus a little state. */
export interface HaloControls {
  /** The tracker's mode ('halo' when Halo runs). */
  mode: string
  arranging: boolean
  /** Items waiting across all apps. */
  waiting: number
  values: Record<ControlBool, boolean> & Record<ControlNum, number>
}

const decimals = (step: number) => (String(step).split('.')[1] ?? '').length

/** Keep a number in range and on the step grid (no 4.2000000000000002). */
export function snap(key: ControlNum, v: number): number {
  const { min, max, step } = CONTROL_NUMS[key]
  const k = Math.min(max, Math.max(min, v))
  return Number((Math.round(k / step) * step).toFixed(decimals(step)))
}

/** One step up (+1) or down (-1) from `v`. */
export function stepControl(key: ControlNum, v: number, dir: 1 | -1): number {
  return snap(key, v + dir * CONTROL_NUMS[key].step)
}

/** A change from the phone, checked: what to apply, or null if the key or value isn't allowed. */
export function checkControl(key: unknown, value: unknown): { key: ControlBool; value: boolean } | { key: ControlNum; value: number } | null {
  if (typeof key !== 'string') return null
  if ((CONTROL_BOOLS as readonly string[]).includes(key)) return typeof value === 'boolean' ? { key: key as ControlBool, value } : null
  if (Object.hasOwn(CONTROL_NUMS, key) && typeof value === 'number' && Number.isFinite(value)) {
    return { key: key as ControlNum, value: snap(key as ControlNum, value) }
  }
  return null
}

export function isControlAction(a: unknown): a is ControlAction {
  return typeof a === 'string' && (CONTROL_ACTIONS as readonly string[]).includes(a)
}
