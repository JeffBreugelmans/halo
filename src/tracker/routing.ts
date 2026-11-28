/**
 * What a glasses touch (or its keyboard stand-in) does, as a pure function of
 * the touch and the tracker state. main.ts carries out the returned action.
 *
 * Source rules:
 * - Only a touch the host positively tags as the R1 ring ('ring') drives the
 *   laptop screen (scroll the doc, zoom the map).
 * - Temple touches and untagged ones ('unknown') drive the glasses UI. The
 *   SDK puts eventSource only on sysEvents, and taps on a text container arrive
 *   as textEvents, so on device most touches may well be 'unknown'. Treating
 *   'unknown' as the ring would leave map mode with no way out.
 *
 * Halo mode: tap acts on the open card, any swipe moves through its options
 * (with no card open a swipe still changes mode, so there is always a way
 * out), and hold is push-to-talk on a chat card. A hold whose release never
 * arrives is ended by a tap, or by Halo's 15 s limit.
 *
 * Double-tap is never routed here: the glasses page exits on it before
 * anything else (headgames rule), so the tracker only notes it.
 */
import type { GlassesInput, InputSource } from '../shared/protocol'
import type { Mode } from './frames'

export type Action =
  | { do: 'none' }
  | { do: 'toggleStatus' }
  | { do: 'captureAim' }
  | { do: 'captureCalib' }
  | { do: 'undoCalib' }
  | { do: 'panelAction'; id: string }
  | { do: 'dropPin' }
  | { do: 'centreMap' }
  | { do: 'setMode'; mode: Mode }
  | { do: 'cycleMode'; dir: 1 | -1 }
  | { do: 'panelScroll'; id: string; dir: 1 | -1 }
  | { do: 'scrollDoc'; dir: 1 | -1 }
  | { do: 'zoomMap'; dz: number }
  | { do: 'haloTap' }
  | { do: 'haloClose' }
  | { do: 'haloMove'; dir: 1 | -1 }
  | { do: 'haloTalk'; on: boolean }
  | { do: 'haloSkipSetup' }
  | { do: 'haloPoint'; on: boolean }
  | { do: 'grabTap' }
  | { do: 'haloDrag'; on: boolean }
  | { do: 'haloArrangeDone' }
  | { do: 'haloDragCancel' }

export interface RouteState {
  mode: Mode
  /** Focused panel in panels mode, else null. */
  focused: string | null
  /** Calibration taps collected so far. */
  calibSamples: number
  /** Halo mode: is a card open, can it take speech, is the mic open. */
  halo?: {
    open: boolean; canTalk: boolean; talking: boolean; setup?: boolean; away?: boolean
    /** Look and grab: a hold with no card open points at the laptop; pointing = held now; grab = a grab card waits for a tap. */
    canPoint?: boolean; pointing?: boolean; grab?: boolean
    /** Arrange mode: icons can be moved; dragging = one is held and follows the gaze. */
    arranging?: boolean; dragging?: boolean
  }
}

export function route(kind: GlassesInput, source: InputSource, s: RouteState): Action {
  switch (kind) {
    case 'double':
      // Halo: a double-tap closes the open card (the phone passes it on only
      // then, and only once, so the next one still offers to exit the app).
      return s.mode === 'halo' && s.halo?.open && !s.halo.arranging ? { do: 'haloClose' } : { do: 'none' }
    case 'holdRelease':
      if (s.mode === 'halo' && s.halo?.dragging) return { do: 'haloDrag', on: false }
      if (s.mode === 'halo' && s.halo?.pointing) return { do: 'haloPoint', on: false }
      return s.mode === 'halo' && s.halo?.talking ? { do: 'haloTalk', on: false } : { do: 'none' }
    case 'hold':
      // Halo: hold skips first-run setup, and is push-to-talk on an open card (release ends it).
      if (s.mode === 'halo' && s.halo?.setup) return { do: 'haloSkipSetup' }
      // Arrange mode: hold grabs the icon in the box; release drops it where you look.
      if (s.mode === 'halo' && s.halo?.arranging) return { do: 'haloDrag', on: !s.halo.dragging }
      if (s.mode === 'halo' && s.halo?.canTalk) return { do: 'haloTalk', on: !s.halo.talking }
      if (s.mode === 'halo' && (s.halo?.canPoint || s.halo?.pointing)) return { do: 'haloPoint', on: !s.halo.pointing }
      // In halo a stray hold does nothing (it used to bring the status row back,
      // Jeff Nov 27); S on the laptop still toggles it.
      return s.mode === 'halo' ? { do: 'none' } : { do: 'toggleStatus' }
    case 'click':
      if (s.mode === 'halo') {
        // Arrange mode: a tap drops a held icon (in case no release arrives), else finishes.
        if (s.halo?.arranging) return s.halo.dragging ? { do: 'haloDrag', on: false } : { do: 'haloArrangeDone' }
        if (s.halo?.talking) return { do: 'haloTalk', on: false }
        if (s.halo?.pointing) return { do: 'haloPoint', on: false }
        return s.halo?.grab ? { do: 'grabTap' } : { do: 'haloTap' }
      }
      if (s.mode === 'aim') return { do: 'captureAim' }
      if (s.mode === 'calib') return { do: 'captureCalib' }
      if (s.mode === 'panels') return s.focused ? { do: 'panelAction', id: s.focused } : { do: 'dropPin' }
      if (s.mode === 'map') return { do: 'centreMap' }
      return { do: 'setMode', mode: 'aim' }
    case 'scrollUp':
    case 'scrollDown': {
      const dir = kind === 'scrollUp' ? -1 : 1
      // Arrange mode: a swipe while holding an icon puts it back (the glasses'
      // Esc); otherwise swipes do nothing, so a slip can't leave halo mid-arrange.
      if (s.mode === 'halo' && s.halo?.arranging) return s.halo.dragging ? { do: 'haloDragCancel' } : { do: 'none' }
      if (s.mode === 'panels' && s.focused) return { do: 'panelScroll', id: s.focused, dir }
      // Halo: any swipe (ring or temple) moves through the open card's options,
      // or through the away list when there is no face (ring-only). During
      // setup it does nothing, so a slip can't leave halo mode half set up.
      if (s.mode === 'halo' && (s.halo?.open || s.halo?.setup || s.halo?.away)) return { do: 'haloMove', dir }
      // In calibration a swipe up undoes the last tap. Leaving with a swipe
      // down keeps the taps, so a slip of the finger costs nothing.
      if (s.mode === 'calib' && dir === -1 && s.calibSamples > 0) return { do: 'undoCalib' }
      if (source === 'ring' && s.mode === 'doc') return { do: 'scrollDoc', dir }
      if (source === 'ring' && s.mode === 'map') return { do: 'zoomMap', dz: dir === -1 ? 0.5 : -0.5 }
      return { do: 'cycleMode', dir }
    }
  }
}
