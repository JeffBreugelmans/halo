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

export interface RouteState {
  mode: Mode
  /** Focused panel in panels mode, else null. */
  focused: string | null
  /** Calibration taps collected so far. */
  calibSamples: number
}

export function route(kind: GlassesInput, source: InputSource, s: RouteState): Action {
  switch (kind) {
    case 'double':
    case 'holdRelease':
      return { do: 'none' }
    case 'hold':
      return { do: 'toggleStatus' }
    case 'click':
      if (s.mode === 'aim') return { do: 'captureAim' }
      if (s.mode === 'calib') return { do: 'captureCalib' }
      if (s.mode === 'panels') return s.focused ? { do: 'panelAction', id: s.focused } : { do: 'dropPin' }
      if (s.mode === 'map') return { do: 'centreMap' }
      return { do: 'setMode', mode: 'aim' }
    case 'scrollUp':
    case 'scrollDown': {
      const dir = kind === 'scrollUp' ? -1 : 1
      if (s.mode === 'panels' && s.focused) return { do: 'panelScroll', id: s.focused, dir }
      // In calibration a swipe up undoes the last tap. Leaving with a swipe
      // down keeps the taps, so a slip of the finger costs nothing.
      if (s.mode === 'calib' && dir === -1 && s.calibSamples > 0) return { do: 'undoCalib' }
      if (source === 'ring' && s.mode === 'doc') return { do: 'scrollDoc', dir }
      if (source === 'ring' && s.mode === 'map') return { do: 'zoomMap', dz: dir === -1 ? 0.5 : -0.5 }
      return { do: 'cycleMode', dir }
    }
  }
}
