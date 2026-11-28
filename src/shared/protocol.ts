/**
 * Messages between the laptop tracker page and the phone glasses page, carried
 * by the WebSocket relay in server/relay.ts (hosted by the Vite dev server).
 *
 * The phone is a THIN CLIENT: the tracker composes the finished HUD text, the
 * phone only pushes it to the glasses and reports back. All the maths stays on
 * the laptop, where devtools are.
 */
import type { HaloControls } from './controls'

export const RELAY_PATH = '/relay'

/**
 * tracker and glasses are this app's two ends. viewer is the capture page
 * (capture.html), which listens to both and sends nothing. source is another
 * app's frame tap (src/capture/tap.ts) that only viewers hear.
 */
export type Role = 'tracker' | 'glasses' | 'viewer' | 'source' | 'pointer'

/**
 * Look and grab: while Jeff holds the touchpad with no card open, the tracker
 * streams where his line of sight meets the screen, as fractions of the screen
 * (0..1 from the top-left), to the Chrome extension (relay role 'pointer'). On
 * release it sends one last message with holding false, and the extension
 * posts the image under the dot to /halo/grab/pick.
 */
export interface Gaze {
  t: 'gaze'; u: number; v: number; holding: boolean
  /** Which hold this is; the extension posts its pick with the same number, and the plan asks for it. */
  seq: number
}

export type ToGlasses =
  /** A complete text frame for the single full-screen container. */
  | { t: 'frame'; seq: number; text: string }
  | { t: 'ping'; id: number; sentAt: number }
  /**
   * Open or close the glasses microphone (halo mode, hold to talk). On close the
   * phone uploads what it heard to /halo/stt and answers with a 'speech' message.
   */
  | { t: 'mic'; on: boolean }
  /**
   * Switch the glasses' IMU stream on or off (halo without the webcam: nod
   * down / chin up). `pace` is the SDK's ImuReportPace code, 100 to 1000.
   */
  | { t: 'imu'; on: boolean; pace?: number }
  /**
   * The open Halo card's slot, for the pixel-art icon in the HUD's top right
   * corner (src/shared/icons.ts); null clears it. Latest wins. The glasses add
   * the image container on the first one, so a tracker that never sends this
   * leaves the page as plain text.
   */
  | { t: 'icon'; slot: string | null }
  /**
   * Whether a Halo card is open. While one is, the phone hands a double-tap to
   * the tracker (which closes the card) instead of offering to exit, once.
   */
  | { t: 'card'; open: boolean }
  /** Halo's settings and state for the phone page's controls (src/shared/controls.ts); sent when they change. */
  | { t: 'controls'; c: HaloControls }

export type GlassesInput = 'click' | 'double' | 'scrollUp' | 'scrollDown' | 'hold' | 'holdRelease'

/** Which surface a touch came from (EventSourceType). The R1 ring drives the laptop screen. */
export type InputSource = 'ring' | 'left' | 'right' | 'unknown'

export type ToTracker =
  | { t: 'pong'; id: number; sentAt: number }
  /** Sent after each push to the glasses completes. pushMs = textContainerUpgrade round trip. */
  | { t: 'shown'; seq: number; ok: boolean; pushMs: number; fps: number }
  | { t: 'input'; kind: GlassesInput; source?: InputSource }
  | { t: 'status'; bridge: 'waiting' | 'ready'; created?: number }
  /** How the last corner icon went. After two failures the glasses stop trying for this session. */
  | { t: 'iconState'; slot: string | null; ok: boolean; error?: string; off?: boolean }
  /** Mic state changes, so the tracker can show "listening". bytesPerSec helps check the PCM rate on device. */
  | { t: 'mic'; on: boolean; ok: boolean; bytes?: number; bytesPerSec?: number }
  /** What the glasses mic heard, transcribed by the server, or why not. */
  | { t: 'speech'; text?: string; error?: string }
  /** One IMU sample as the SDK reports it (units undocumented, see imuGesture.ts). `at` is the phone's clock, ms. */
  | { t: 'imu'; x: number; y: number; z: number; at: number }
  /** imuControl's answer. ok false: no IMU on this host, so halo stays on the ring. */
  | { t: 'imuState'; on: boolean; ok: boolean; error?: string }
  /** The phone page changes a Halo setting; checked with checkControl before it is applied. */
  | { t: 'setControl'; key: string; value: boolean | number }
  /** The phone page runs a Halo action (isControlAction). */
  | { t: 'controlAction'; action: string }

/** Sent by the relay itself to everyone whenever the set of peers changes. */
export type FromRelay = { t: 'peers'; tracker: number; glasses: number; viewer?: number; pointer?: number }

/**
 * Pairing (server/pairing.ts). The relay answers these itself; they are never
 * forwarded. Unpaired glasses get a code to show; the laptop page sends it
 * back as { t: 'pair', code }; both then get the same token and reconnect
 * with ?session=<token>. Either side can { t: 'unpair' }.
 */
export interface PairCode { t: 'pairCode'; code: string; expiresAt: number }
export interface PairState { t: 'pairState'; state: 'home' | 'paired' | 'unpaired'; mode: 'auto' | 'on' }
export type PairRequest = { t: 'pair'; code: string } | { t: 'unpair' }
export type FromPairing =
  | PairCode
  | PairState
  | { t: 'paired'; token: string }
  | { t: 'unpaired' }
  | { t: 'pairError'; error: string }

/**
 * Sent by the relay to trackers when something POSTs to /notify (see
 * server/relay.ts), e.g. `curl -d "build passed" localhost:4173/notify?from=CI`.
 */
export type Notify = {
  t: 'notify'; from: string; text: string
  /** A halo slot id (chat, web, repo, spark, events): the item goes to that slot instead of the inbox. */
  slot?: string
}
export const NOTIFY_PATH = '/notify'

/** Halo endpoints on the dev server (server/halo.ts). Keys stay on the laptop. */
export const HALO_ASSIST_PATH = '/halo/assist'
export const HALO_STT_PATH = '/halo/stt'
/** Live sources (server/hub.ts): blocking asks, outcomes back to the source, the current items. */
export const HALO_ASK_PATH = '/halo/ask'
export const HALO_OUTCOME_PATH = '/halo/outcome'
export const HALO_ITEMS_PATH = '/halo/items'
export const HALO_HOOK_PATH = '/halo/hook.mjs'
export const HALO_TAKE_PATH = '/halo/take'
/** Link a slot to a backend from the laptop panel (server/link.ts). */
export const HALO_LINK_PATH = '/halo/link'
/** "Jeff is busy on the laptop" pings and the focus switch (server/link.ts). */
export const HALO_ACTIVITY_PATH = '/halo/activity'
/** The IMU probe (imu.html) saves its labelled takes here (server/imuLog.ts). */
export const IMU_RECORDING_PATH = '/imu/recording'

/** Backends a slot can be linked to. 'demo' is the scripted mock. */
export const LINK_SOURCES = ['telegram', 'claude-code', 'discord', 'webhook', 'demo'] as const
export type LinkSource = (typeof LINK_SOURCES)[number]

/** A slot's link, as the server sees it. */
export interface LinkState {
  slot: string
  source: LinkSource
  /** connected: items can arrive now. waiting: set up, the backend has not shown up yet. missing: needs a key or setup first. */
  state: 'connected' | 'waiting' | 'missing'
  /** One line for the panel and the HUD: a bot name, what is missing, or what to run. */
  detail: string
  /** A command to copy (webhook curl, the hook installer), when there is one. */
  how?: string
}

/** What Jeff did with an item. 'send' carries a reply (or the choice he picked). */
export type Outcome =
  | { do: 'send'; text: string }
  | { do: 'approve' }
  | { do: 'skip' }

/** An item from a live source on the server (an ask, Discord), as pushed to trackers. */
export interface ExtItem {
  id: string
  slot: string
  from: string
  text: string
  /** The app it came through ("Telegram"), shown after the sender on the card header. */
  via?: string
  meta?: string
  /** Fixed answers (e.g. Allow / Deny); a chat card shows these instead of Claude's drafts. */
  choices?: string[]
  /** Which source it came from, for the laptop panel. */
  source: string
}

/** Server → tracker pushes about live items. */
export type HaloPush =
  | { t: 'haloItem'; item: ExtItem }
  | { t: 'haloGone'; id: string; why: string }
  | { t: 'haloTake'; script?: string }
  | { t: 'haloLink'; link: LinkState }
  /** Activity on the laptop (focus mode). `focus` switches focus mode on or off. */
  | { t: 'haloActivity'; focus?: boolean }

/** GET /halo/items: items still waiting, and which slots have a live source. */
export interface HaloItems { items: ExtItem[]; sources: Record<string, string>; links?: LinkState[] }

/** What the tracker asks Claude about one halo item (POST /halo/assist). */
export interface AssistRequest {
  /**
   * 'brief' when an item arrives or its card opens; 'talk' when Jeff said
   * something about it; 'revise' when he asked for the selected draft to be
   * rewritten ("shorter", "warmer"): `draft` is that draft, `utterance` how.
   */
  kind: 'brief' | 'talk' | 'revise'
  draft?: string
  /** Slot label and what it stands for, e.g. "repo" / "a cloud coding agent". */
  slot: string
  role: string
  /** Who or what is asking, e.g. "spatialG2 agent". */
  from: string
  /** The item's full text. */
  text: string
  /** Earlier turns about this item on the glasses. */
  history: { who: 'you' | 'claude'; text: string }[]
  /** What Jeff just said (kind 'talk'). */
  utterance?: string
  /** Fixed answers the source accepts; if his words pick one, the first draft is exactly it. */
  choices?: string[]
}

export interface AssistResult {
  /** One or two short lines on what this needs. */
  summary: string
  /** Claude's short answer to Jeff ('talk'), or '' for 'brief'. */
  say: string
  /** Up to three replies Jeff could send, best first, in his voice. */
  drafts: string[]
}
