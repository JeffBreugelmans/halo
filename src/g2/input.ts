/**
 * Event normalisation for the EvenHub bridge.
 *
 * Two rules here were each paid for with a debugging session — do not
 * "simplify" either one away:
 *
 * 1. A PRESENT-BUT-TYPELESS EVENT MEANS CLICK. The host can deliver a tap as
 *    `textEvent: {}` with no eventType at all. Reading `eventType` straight
 *    leaves it undefined, so the tap matches no branch and vanishes silently —
 *    the game looked like it ignored "tap to fly" entirely. Conference
 *    Confetti's shipped glasses.ts has always had `(eventType ?? 0)` for
 *    exactly this reason.
 *
 * 2. IMU IS IDENTIFIED BY ITS PAYLOAD, NOT ITS TYPE TAG. Because of rule 1, a
 *    typeless IMU sample would default to 0 == CLICK and fire a phantom tap
 *    dozens of times a second. So `imuData` is checked FIRST, before any
 *    defaulting happens.
 */
import { OsEventTypeList } from '@evenrealities/even_hub_sdk'

export type G2Event =
  | { kind: 'imu'; x: number; y: number; z: number }
  | { kind: 'click' }
  | { kind: 'double' }
  | { kind: 'scrollUp' }
  | { kind: 'scrollDown' }
  | { kind: 'hold' }
  | { kind: 'holdRelease' }
  | { kind: 'foregroundEnter' }
  | { kind: 'foregroundExit' }
  | { kind: 'other'; type: number | undefined }

type RawSys = { eventType?: number; imuData?: { x?: number; y?: number; z?: number } }
type RawText = { eventType?: number }

export function normalize(event: unknown): G2Event {
  const e = event as { sysEvent?: RawSys; textEvent?: RawText }
  const sys = e.sysEvent
  const txt = e.textEvent

  // Rule 2: payload before type tag.
  if (sys?.imuData) {
    const d = sys.imuData
    return { kind: 'imu', x: d.x ?? 0, y: d.y ?? 0, z: d.z ?? 0 }
  }

  // Rule 1: a present event with no type is a click.
  const sysT = sys ? (sys.eventType ?? 0) : undefined
  const txtT = txt ? (txt.eventType ?? 0) : undefined
  const is = (t: OsEventTypeList) => sysT === t || txtT === t

  if (is(OsEventTypeList.DOUBLE_CLICK_EVENT)) return { kind: 'double' }
  if (is(OsEventTypeList.CLICK_EVENT)) return { kind: 'click' }
  if (is(OsEventTypeList.SCROLL_TOP_EVENT)) return { kind: 'scrollUp' }
  if (is(OsEventTypeList.SCROLL_BOTTOM_EVENT)) return { kind: 'scrollDown' }
  if (is(OsEventTypeList.LONG_PRESS_EVENT)) return { kind: 'hold' }
  if (is(OsEventTypeList.LONG_PRESS_RELEASE_EVENT)) return { kind: 'holdRelease' }
  if (sysT === OsEventTypeList.FOREGROUND_ENTER_EVENT) return { kind: 'foregroundEnter' }
  if (sysT === OsEventTypeList.FOREGROUND_EXIT_EVENT) return { kind: 'foregroundExit' }
  return { kind: 'other', type: sysT ?? txtT }
}

/** Human-readable name for an event-type code, for diagnostics UI. */
export function eventName(k: number | string): string {
  const names: Record<number, string> = {
    0: 'click', 1: 'up', 2: 'down', 3: 'dbl', 4: 'fgEnter', 5: 'fgExit',
    6: 'abnExit', 7: 'sysExit', 8: 'IMU', 9: 'hold', 10: 'holdRel',
  }
  return typeof k === 'number' ? (names[k] ?? `t${k}`) : String(k)
}
