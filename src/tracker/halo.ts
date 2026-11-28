/**
 * Halo: a taskbar in the room around the laptop. Five icons hang beside and
 * above the monitor, one per thing that may need Jeff (see haloSources.ts).
 *
 * - Collapsed, an icon is one world-locked line: "· repo" when idle,
 *   "● repo 2" when two items wait.
 * - Point your face at an icon for a moment and its card opens. The card is
 *   head-locked (centred on the display) so it stays still while you read and
 *   nod; it stays open while that icon is roughly ahead (a generous box, see
 *   KEEP_X/KEEP_Y) and closes RELEASE_MS after you look away, for example back
 *   at the laptop screen.
 * - An item nobody has opened yet puts an edge arrow on the HUD that points
 *   at its icon: "< chat", "^ repo", "proxie >".
 *
 * Two kinds of card:
 *  chat   Claude's one-line summary, then up to three replies Claude drafted
 *         and "dismiss". Swipe moves the ◆, tap does it, nod or a thumbs-up
 *         does it, a pointing-finger swipe sideways at the webcam dismisses. Hold to talk: what you say goes to Claude with the item,
 *         and Claude's first new draft carries out what you said.
 *  queue  one suggestion at a time with a fact line, then "keep" and "skip".
 *         Swipe moves, tap chooses, nod / thumbs-up keeps, finger swipe skips.
 *
 * Around the cards:
 *  launch   the Halo icon in glyphs and one status line, for SPLASH_MS.
 *  setup    first run: aim at the laptop screen (tap), nod once (the tracker
 *           tunes the nod detector to it; tap skips), then find each icon.
 *           Hold skips it. The demo build starts with it done.
 *  links    each slot shows whether a backend fills it: "× repo" until it is
 *           linked, a ★ flash when it is.
 *  focus    while Jeff works on the laptop, non-urgent items wait quietly
 *           ("focus · 2 held") and come out when he pauses for PAUSE_MS.
 *           Asks and urgent items still get their arrow.
 *  revise   on a chat card, "shorter", "warmer", "more formal" rewrites the
 *           selected draft; it still only goes out on a tap or nod.
 *  roam     Roam (no face: no camera, tracking lost, or the Roam setting) lists every
 *           slot: swipe moves the ◆, tap pins that card open, "back" closes it.
 *  handoff  Roam to Desk: when the face is found, each row flies to its icon (or to
 *           the display edge toward it, as the arrow "< chat"), and back into the
 *           stack when the face is lost: HANDOFF_MS in a few eased steps, so the
 *           glasses' slow redraws still show each one. handoffMs = 0 switches at once.
 *  imu      the glasses' own IMU on that card (imuGesture.ts): a deliberate nod
 *           down sends after "sending..." (SEND_GRACE_MS, a tap cancels), a chin
 *           lift dismisses with "tap to undo" (UNDO_MS). Nothing is passed on
 *           until that line runs out, so cancel and undo really take it back.
 *  hands    webcam hand gestures (hands.ts, handGesture): thumbs-up held half
 *           a second is yes, a pointing-finger swipe sideways is no, both
 *           behind the same line; a swipe cancels "sending...". Finger swipes
 *           up and down move the ◆ like a ring swipe: with or without the ring.
 *
 * Pure apart from its own state: time, pose and Claude are passed in, so the
 * tests drive it with a fake clock and a fake assistant.
 */
import { GLYPH, LINE_H, ROWS, SCREEN_W, hudSafe, rowY, textWidth, truncate, wrapText, type HudItem } from '../shared/hud'
import { ICON_BOX, ICON_SLOTS, ICON_TEXT_RIGHT } from '../shared/icons'
import { IDENTITY, dirFromYawPitch, scale, type Pose, type Vec3 } from '../shared/math'
import type { AssistRequest, AssistResult } from '../shared/protocol'
import { hitScreenPlane, hudRay, projectToHud, screenPoint, type HudModel, type ScreenSetup } from './geometry'
import { SLOTS, type HaloItem, type MockFeed, type Outcome, type SlotDef } from './haloSources'
import type { ImuGesture } from './imuGesture'
import { FocusTracker, GAZE, indicator, onDisplay } from './space'

export type AssistFn = (r: AssistRequest) => Promise<AssistResult | { offline: true } | { error: string }>

/**
 * How far (degrees, each way) an icon may be from the gaze point and still
 * open: the open zone is a square. In degrees, not HUD px, so it holds when
 * calibration changes the FOV. It was ±70 × ±40 px (≈ ±3° × ±1.7° at 25°), and
 * on the glasses (2026-11-25) cards were hard to open: people turn their eyes
 * part of the way, and the tracker only sees the head. 5° then felt too big once
 * the zone was drawn as a box, so 4° sideways × 0.6 of that up/down; Jeff found
 * that too wide and flat (2026-11-27), so a square of ±3° (about the same
 * area); after trying it, a text row (27 px ≈ 1.2° at 25°) more up, down and
 * each side: ±4.2°. The side panel's "open a card within" (`haloBoxDeg`) tunes it.
 */
export const HIT_DEG = 4.2

/**
 * The open zone's four corners. ┌ ┐ └ ┘ are box drawing, the same Unicode block
 * as ─, and pretext measures them 20 px like ─ (a glyph the font lacks measures
 * 4 px). Confirmed on the G2 on 2026-11-25 (Jeff saw the box). ZONE_CORNERS =
 * false falls back to "[" "]".
 */
const ZONE_CORNERS = true
const CORNER = { tl: '┌', tr: '┐', bl: '└', br: '┘' } as const

/** Marks for the open zone `box` around `c` (the sight point), drawn under everything else. */
export function zoneMarks(box: { x: number; y: number }, c: { x: number; y: number } = GAZE): HudItem[] {
  const x0 = c.x - box.x, x1 = c.x + box.x
  if (!ZONE_CORNERS) return [{ x: x0, y: c.y, text: '[' }, { x: x1, y: c.y, text: ']' }]
  // Keep the corners on text rows: down to the hint row (a notice there wins
  // the row, composeFrame drops the corner), and not past the top.
  const clampY = (y: number) => Math.max(rowY(0), Math.min(rowY(HINT_ROW), y))
  const y0 = clampY(c.y - box.y), y1 = clampY(c.y + box.y)
  return [
    { x: x0, y: y0, text: CORNER.tl, align: 'left' },
    { x: x1 - textWidth(CORNER.tr), y: y0, text: CORNER.tr, align: 'left' },
    { x: x0, y: y1, text: CORNER.bl, align: 'left' },
    { x: x1 - textWidth(CORNER.br), y: y1, text: CORNER.br, align: 'left' },
  ]
}

/** Where the natural line of sight falls, relative to the head (yaw / pitch, degrees). */
export interface Sight { yaw: number; pitch: number }

/**
 * The open zone's centre on the display (HUD px): where the natural line of
 * sight `sight` crosses it. The G2's display sits above the line of sight, so
 * its centre is not where you look. With `sight` null, the display centre. The
 * HUD is fixed to the head, so this needs only the display model, not the pose.
 * Clamped so an icon caught there is still drawn (rows 1 to HINT_ROW - 1).
 */
export function sightPoint(hud: HudModel, sight: Sight | null): { x: number; y: number } {
  if (!sight) return { ...GAZE }
  const head: Pose = { R: IDENTITY, t: [0, 0, 0] }
  const p = projectToHud(head, { ...hud, eyeOffset: [0, 0, 0] }, scale(dirFromYawPitch(sight.yaw, sight.pitch), 100))
  if (!p) return { ...GAZE }
  return {
    x: Math.max(60, Math.min(SCREEN_W - 60, p.x)),
    y: Math.max(rowY(1), Math.min(rowY(HINT_ROW - 1), p.y)),
  }
}

/** "• • · · ·": how much of the hold has passed, in confirmed glyphs only. */
export function holdBar(frac: number): string {
  const k = Math.max(0, Math.min(HOLD_STEPS, Math.floor(frac * HOLD_STEPS)))
  return Array.from({ length: HOLD_STEPS }, (_, i) => (i < k ? GLYPH.bullet : GLYPH.mid)).join(' ')
}

/** Half-size of the open box (a square) in HUD px for `deg`, at the display centre. */
export function hitBox(hud: HudModel, deg: number): { x: number; y: number } {
  const f = (SCREEN_W / 2) / Math.tan((hud.hfovDeg * Math.PI) / 360)
  const x = f * Math.tan((deg * Math.PI) / 180)
  return { x, y: x }
}
/** While a card is open, its icon may wander this far from the gaze point. */
export const KEEP_X = 330, KEEP_Y = 260
/**
 * Hold an icon inside the open zone this long to open its card (side panel:
 * "hold to open"). Was 250 ms, invisible; now a bar under the icon fills.
 */
export const DWELL_MS = 800
/** Show the open zone's brackets once an icon is within this many zone widths. */
const APPROACH = 2.5
/** Steps in the hold-progress bar under the icon. */
const HOLD_STEPS = 5
export const RELEASE_MS = 700
/** An item counts as seen once its card has been open this long. */
export const SEEN_MS = 600
/** Gestures only count once the card has been open this long (no accidental yes). */
export const GESTURE_AFTER_MS = 600
const TOAST_MS = 2500
/** Glasses-only gestures: how long "sending..." waits for a cancel, and how long a dismiss can be undone. */
export const SEND_GRACE_MS = 1500
export const UNDO_MS = 3000
const TALK_MAX_MS = 15000
export const SPLASH_MS = 2600
/** Focus mode: no laptop activity for this long counts as a pause. */
export const PAUSE_MS = 4000
const LINK_FLASH_MS = 2500
const SETUP_DONE_MS = 2500

/** Where each icon is, from the laptop, for the setup prompts. */
const WAY: Record<SlotDef['pos'], string> = { left: 'left', right: 'right', topLeft: 'up and left', top: 'up', topRight: 'up and right' }

type Setup =
  | { step: 'aim' }
  | { step: 'nod' }
  | { step: 'look'; i: number; since: number | null }
  | { step: 'done'; until: number; skipped: boolean }

/** A slot's backend, for the icons and the launch line. null: nothing fills it. */
export interface SlotLink { source: string; state: 'connected' | 'waiting' | 'missing' }

/**
 * The hand-off between the away list and the icons (see "handoff" above).
 * 800 ms in steps of about HANDOFF_STEP_MS: a sparse frame pushes in roughly
 * 100 to 160 ms on the G2 (full-screen text is about 6 fps), so each step is
 * one push and the motion reads as a move, not a blur the BLE link drops.
 */
export const HANDOFF_MS = 800
export const HANDOFF_STEP_MS = 130

/** Eased 0..1, slow at both ends. */
export function easeInOut(t: number): number {
  const u = Math.max(0, Math.min(1, t))
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2
}

type Pt = { x: number; y: number }
/** Where a slot is drawn in the spatial view: its icon, or its edge arrow when the icon is off the display. */
interface Spot extends Pt { text: string }

/** Card text width and rows. Row ROWS-1 is the status row. */
const CARD_W = 540
const LEFT = (SCREEN_W - CARD_W) / 2
const HINT_ROW = ROWS - 2

export interface Brief {
  summary: string
  say: string
  drafts: string[]
  /** A request to Claude is in flight. */
  busy: boolean
  /** Where the current answer came from. */
  by: 'claude' | 'offline' | 'none'
  error?: string
}

interface ItemState {
  item: HaloItem
  brief: Brief
  history: { who: 'you' | 'claude'; text: string }[]
  /** Last thing Jeff said about it, for the card. */
  lastYou?: string
  /** Items with fixed choices: what his last words picked (a choice, or his own words). */
  picked?: string
}

export interface SlotView {
  def: SlotDef
  anchor: Vec3
  pending: number
  unseen: number
}

export interface HaloLog { at: number; slot: string; text: string }

export class Halo {
  readonly focus = new FocusTracker(DWELL_MS, RELEASE_MS)
  /** Open an icon within this many degrees of the gaze (side panel: "open a card within"). */
  hitDeg = HIT_DEG
  /**
   * Centre of the open zone in HUD px: where the natural line of sight crosses
   * the display (sightPoint), set by the tracker from Halo setup's measurement.
   * Cards and hints stay centred on the display; only the aiming moves.
   */
  sight: { x: number; y: number } = { ...GAZE }
  /** Pending items per slot, oldest first. */
  private queue = new Map<string, ItemState[]>()
  private seen = new Set<string>()
  /** Selected option on the open card. */
  private sel = 0
  private selFor: string | null = null
  private talking: { id: string; since: number } | null = null
  private transcribing: string | null = null
  private transcribingSince = 0
  private toast: { text: string; until: number } | null = null
  /** What happened, newest first, for the laptop panel. */
  readonly log: HaloLog[] = []
  /** Where each slot's icon hangs, set by layout(). */
  private anchors = new Map<string, Vec3>()
  /** Icons Jeff moved in arrange mode (screen frame, cm); layout() uses these over the defaults. */
  private custom = new Map<string, Vec3>()
  /**
   * Arrange mode: `id` is the icon in the box (or being moved), `drag` while it
   * is held and follows the gaze, `at` where it would land.
   */
  private arrange: { id: string | null; drag: boolean; at: Vec3 | null; from?: Vec3 } | null = null
  /** An icon was dropped in arrange mode: save its new place. */
  onArranged: ((id: string, at: Vec3) => void) | null = null
  /** The item whose card was open most recently, so typed or late speech still lands on it. */
  private lastOpen: { id: string; at: number } | null = null

  /** Called when Jeff resolves an item, so a live source hears back. */
  onResolve: ((item: HaloItem, o: Outcome) => void) | null = null
  /** Setup's aim step: capture the pose as "looking at the screen centre". False if there is no pose. */
  onAim: (() => boolean) | null = null
  /** Setup finished or was skipped. */
  onSetupDone: ((skipped: boolean) => void) | null = null

  private splashUntil = 0
  private splashLine = ''
  private setup: Setup | null = null
  /** Setup asks for one nod after the aim (the tracker turns this off without webcam gestures). */
  nodStep = true
  private links = new Map<string, SlotLink | null>()
  private flash = new Map<string, number>()
  /** Focus mode is switched on (it only holds items while he is active). */
  focusMode = false
  /**
   * Show the open card's slot as pixel art in the top right corner (setting
   * haloCornerIcon). The card then keeps its top two rows clear of it.
   */
  cornerIcon = false
  /** The slot whose card the last frame() drew, when cornerIcon is on: the corner icon to show. */
  iconSlot: string | null = null
  private activeUntil = 0
  private wasWorking = false
  /** Ring-only: the ◆ in the away list, and the card pinned open from it. */
  private awaySel = 0
  private pinned: string | null = null
  /** A Desk card closed by double-tap: kept shut until its icon leaves the box. */
  private shut: string | null = null
  private lastPose = false
  /** Hand-off animation length (side panel: "rows fly to icons"); 0 = the instant switch. */
  handoffMs = HANDOFF_MS
  /** A hand-off in flight: 'in' = away list → icons (face found), 'out' = back. */
  private handoff: { dir: 'in' | 'out'; start: number; from: Map<string, Pt> } | null = null
  /** Where each slot was last drawn (row, icon, arrow, or mid-flight), centred: where a hand-off starts. */
  private drawnAt = new Map<string, Pt>()
  /** What the last frame showed: the away list, the icons, or anything else (card, setup...). */
  private view: 'away' | 'icons' | 'other' = 'other'
  /** A glasses-IMU answer waiting out its cancel / undo line, already off its queue. */
  private later: { slot: string; st: ItemState; o: Outcome; until: number; hand?: boolean } | null = null
  /** IMU gestures are coming in from the glasses, so pinned cards say "nod down · chin up". */
  imuGestures = false

  constructor(private assist: AssistFn, public feed: MockFeed | null = null, readonly slots: SlotDef[] = SLOTS) {
    for (const s of slots) this.queue.set(s.id, [])
  }

  /** Empty every slot and restart the mock timeline. */
  reset(now: number) {
    for (const q of this.queue.values()) q.length = 0
    this.seen.clear()
    this.log.length = 0
    this.talking = this.transcribing = this.toast = this.lastOpen = null
    this.pinned = null
    this.later = null
    this.arrange = null
    // A restart starts clean: setup runs again only if restartHalo asks for it
    // (it used to survive, so a preview or a film take opened in setup).
    this.setup = null
    this.awaySel = 0
    this.flash.clear()
    this.wasWorking = false
    this.focus.update(null, now)
    this.feed?.restart(now)
  }

  // ── Layout ────────────────────────────────────────────────────────────────

  /**
   * Icon anchors, a rectangle around the screen like the Halo app icon: one each
   * side at mid height, and three above the top edge at one height, the outer
   * two straight above the side ones. (Until 2026-11-25 the top corners sat a
   * third of the way in and lower; Jeff wanted them spaced out.)
   */
  layout(s: ScreenSetup, gapCm: number) {
    const tl = screenPoint(s, 0, 0), br = screenPoint(s, s.pxW, s.pxH)
    const midY = (tl[1] + br[1]) / 2, topY = tl[1] + gapCm * 0.9
    const leftX = tl[0] - gapCm, rightX = br[0] + gapCm
    const at: Record<SlotDef['pos'], Vec3> = {
      left: [leftX, midY, 0],
      right: [rightX, midY, 0],
      topLeft: [leftX, topY, 0],
      top: [0, topY, 0],
      topRight: [rightX, topY, 0],
    }
    const a = this.arrange
    for (const d of this.slots) {
      // The icon being dragged sits where he looks; a moved one where he dropped it.
      const dragged = a?.drag && a.id === d.id && a.at ? a.at : null
      this.anchors.set(d.id, dragged ?? this.custom.get(d.id) ?? at[d.pos])
    }
  }

  anchor(id: string): Vec3 { return this.anchors.get(id) ?? [0, 0, 0] }

  // ── Arrange: move icons with the head ─────────────────────────────────────

  /** Icon positions Jeff chose (screen frame, cm), from settings. Others keep the default layout. */
  setCustom(pos: Record<string, readonly [number, number]>) {
    this.custom = new Map(Object.entries(pos).map(([id, p]) => [id, [p[0], p[1], 0] as Vec3]))
  }

  get arranging() { return this.arrange !== null }
  get dragging() { return !!this.arrange?.drag }

  /** Start arranging: no cards open; hold grabs the icon in the box, release drops it. */
  startArrange(now: number) {
    if (this.setup) return
    this.pinned = null
    this.focus.force(null, now)
    this.arrange = { id: null, drag: false, at: null }
    this.toast = null
  }

  /** Finish arranging (a tap). A held icon is dropped first. */
  endArrange(now: number) {
    if (!this.arrange) return
    if (this.arrange.drag) this.dragEnd()
    this.arrange = null
    this.toast = { text: 'icons arranged', until: now + TOAST_MS }
  }

  /** Hold: grab the icon in the box. False (and a hint) when there is none. */
  dragStart(now: number): boolean {
    const a = this.arrange
    if (!a) return false
    if (!a.id) { this.toast = { text: 'look at an icon first, then hold', until: now + TOAST_MS }; return false }
    a.drag = true
    a.at = this.anchor(a.id)
    a.from = a.at
    return true
  }

  /** Esc while holding: put the icon back where it was, saving nothing. */
  dragCancel(now: number) {
    const a = this.arrange
    if (!a?.drag) return
    a.drag = false
    a.at = null
    // Back where it started (layout() would agree: nothing was saved).
    if (a.id && a.from) this.anchors.set(a.id, a.from)
    this.toast = { text: 'move cancelled', until: now + TOAST_MS }
  }

  /** Release: drop the held icon where it is now. Its id, or null. */
  dragEnd(): string | null {
    const a = this.arrange
    if (!a?.drag || !a.id || !a.at) { if (a) a.drag = false; return null }
    a.drag = false
    this.custom.set(a.id, a.at)
    this.anchors.set(a.id, a.at)
    this.onArranged?.(a.id, a.at)
    return a.id
  }

  /** The arrange screen: every icon, the box, the caught or held icon, and what to do. */
  private arrangeFrame(pose: Pose | null, hud: HudModel): HudItem[] {
    const a = this.arrange!
    const items: HudItem[] = [{ x: GAZE.x, y: rowY(0), text: 'arrange icons' }]
    const hint = (text: string) => items.push({ x: GAZE.x, y: rowY(HINT_ROW), text: truncate(this.toast?.text ?? text, CARD_W) })
    if (!pose) { hint('sit facing the camera · tap when done'); return items }
    const box = hitBox(hud, this.hitDeg)
    if (a.drag && a.id) {
      // The held icon goes where the sight line meets the screen's plane.
      const r = hudRay(pose, hud, this.sight.x, this.sight.y)
      const p = hitScreenPlane(r.origin, r.dir)
      if (p && Math.abs(p[0]) < 200 && Math.abs(p[1]) < 150) {
        a.at = [p[0], p[1], 0]
        this.anchors.set(a.id, a.at)
      }
    }
    const icons = this.slots.map(def => ({ def, at: projectToHud(pose, hud, this.anchor(def.id)) }))
    if (!a.drag) {
      const s = this.sight
      const inBox = icons.filter(i => i.at && Math.abs(i.at.x - s.x) <= box.x && Math.abs(i.at.y - s.y) <= box.y)
      const d = (i: (typeof icons)[number]) => Math.hypot(i.at!.x - s.x, i.at!.y - s.y)
      a.id = inBox.length ? inBox.reduce((p, q) => (d(q) < d(p) ? q : p)).def.id : null
    }
    items.push(...zoneMarks(box, this.sight), ...this.iconItems(icons))
    const label = a.id ? this.slots.find(s => s.id === a.id)?.label ?? a.id : ''
    if (a.drag) hint(`moving ${label} ${GLYPH.mid} let go to drop, swipe to cancel`)
    else if (a.id) hint(`hold to move ${label} ${GLYPH.mid} tap when done`)
    else hint('look at an icon, hold to move it · tap when done')
    return items
  }

  // ── Launch, setup, links ──────────────────────────────────────────────────

  /** Show the launch screen: the Halo icon and `line` under it. */
  splash(now: number, line = this.statusLine()) {
    this.splashUntil = now + SPLASH_MS
    this.splashLine = line
  }

  get splashing() { return this.splashUntil > 0 }

  /** Links changed while the splash is up (the server answered late): redo its line. */
  relabelSplash() { if (this.splashing) this.splashLine = this.statusLine() }

  /** Which backend fills each slot. Slots left out count as not linked. */
  setLinks(links: Record<string, SlotLink | null>) {
    for (const d of this.slots) this.links.set(d.id, links[d.id] ?? null)
  }

  /** One slot was (re)linked: light its icon up, or dim it when unlinked. */
  link(slot: string, link: SlotLink | null, now: number) {
    if (!this.queue.has(slot)) return
    const was = this.links.get(slot)
    this.links.set(slot, link)
    const label = this.slots.find(s => s.id === slot)!.label
    if (link?.state === 'connected' && was?.state !== 'connected') {
      this.flash.set(slot, now + LINK_FLASH_MS)
      this.toast = { text: `${GLYPH.star} ${label} linked to ${link.source}`, until: now + TOAST_MS }
      this.note(now, slot, `linked to ${link.source}`)
    } else if (!link) this.note(now, slot, 'unlinked')
  }

  linkOf(slot: string): SlotLink | null { return this.links.get(slot) ?? null }

  /** "5 slots ready" or what is missing, for the launch screen. */
  statusLine(): string {
    const ready = this.slots.filter(d => this.links.get(d.id)?.state === 'connected')
    const live = ready.filter(d => this.links.get(d.id)!.source !== 'demo').map(d => d.label)
    const not = this.slots.filter(d => !ready.includes(d)).map(d => d.label)
    const head = `${ready.length} slot${ready.length === 1 ? '' : 's'} ready`
    const tail = not.length ? `${not.join(', ')} not linked` : live.length ? `${live.join(', ')} live` : 'demo sources'
    return `${head} ${GLYPH.mid} ${tail}`
  }

  /** First-run setup: aim at the screen, then find each icon. */
  startSetup() { this.setup = { step: 'aim' }; this.pinned = null }

  get inSetup() { return this.setup !== null && this.setup.step !== 'done' }

  /** Setup is waiting for one nod (the tracker measures it and calls nodMeasured). */
  get wantsNod() { return this.setup?.step === 'nod' }

  /** The tracker measured his nod: show what it saw and go on to the icons. */
  nodMeasured(text: string, now: number) {
    if (!this.wantsNod) return
    this.toast = { text: `${GLYPH.star} ${text}`, until: now + 1500 }
    this.setupNext(now)
  }

  /** Hold during setup: jump to "All set." and tell the tracker it was skipped (it still marks onboarding done). */
  skipSetup(now: number) {
    if (!this.setup || this.setup.step === 'done') return
    this.setup = { step: 'done', until: now + SETUP_DONE_MS, skipped: true }
    this.onSetupDone?.(true)
  }

  /** Next setup step: aim → look at slot 0 → … → the last slot → done. A tap skips the current icon. */
  private setupNext(now: number) {
    const s = this.setup
    if (!s) return
    if (s.step === 'aim' && this.nodStep) { this.setup = { step: 'nod' }; return }
    const i = s.step === 'aim' || s.step === 'nod' ? 0 : s.step === 'look' ? s.i + 1 : this.slots.length
    if (i < this.slots.length) this.setup = { step: 'look', i, since: null }
    else { this.setup = { step: 'done', until: now + SETUP_DONE_MS, skipped: false }; this.onSetupDone?.(false) }
  }

  // ── Focus mode ────────────────────────────────────────────────────────────

  /** Jeff did something on the laptop (a key, the mouse, a ping from another app). */
  activity(now: number) { this.activeUntil = Math.max(this.activeUntil, now + PAUSE_MS) }

  /** Focus mode is on and he is busy, so non-urgent items wait. */
  working(now: number): boolean {
    return this.focusMode && (now < this.activeUntil || !!this.feed?.working(now))
  }

  private isUrgent(st: ItemState) { return !!st.item.urgent || st.item.live === 'ask' }

  /** Unseen non-urgent items, which focus mode keeps quiet. */
  held(): number {
    let n = 0
    for (const q of this.queue.values()) for (const st of q) if (!this.seen.has(st.item.id) && !this.isUrgent(st)) n++
    return n
  }

  // ── Items ─────────────────────────────────────────────────────────────────

  /** A new item for a slot (mock feed or /notify). Chat items get a Claude brief right away. */
  add(item: HaloItem) {
    const q = this.queue.get(item.slot)
    if (!q || this.find(item.id)) return
    const st: ItemState = { item, history: [], brief: { summary: '', say: '', drafts: [], busy: false, by: 'none' } }
    q.push(st)
    this.note(item.at, item.slot, `${item.from}: ${item.text}`)
    if (this.kind(item.slot) === 'chat') void this.ask(st, 'brief')
  }

  /**
   * A live source now fills this slot: stop its mock items and drop the ones
   * still queued, so a real agent never sits behind a scripted one.
   */
  goLive(slot: string) {
    this.feed?.live.add(slot)
    const q = this.queue.get(slot)
    if (!q) return
    for (let i = q.length - 1; i >= 0; i--) {
      if (q[i].item.live) continue
      const id = q[i].item.id
      this.seen.delete(id)
      if (this.talking?.id === id) this.talking = null
      if (this.transcribing === id) this.transcribing = null
      q.splice(i, 1)
    }
  }

  /** Take an item off (its source gave up or it was answered elsewhere). */
  remove(id: string, now: number, why = ''): boolean {
    if (this.later?.st.item.id === id) {
      this.note(now, this.later.slot, `gone${why ? ` (${why})` : ''}: ${this.later.st.item.from}`)
      this.later = null
      return true
    }
    for (const [slot, q] of this.queue) {
      const i = q.findIndex(s => s.item.id === id)
      if (i < 0) continue
      const [st] = q.splice(i, 1)
      this.seen.delete(id)
      if (this.talking?.id === id) this.talking = null
      if (this.transcribing === id) this.transcribing = null
      if (this.focus.focused === slot && i === 0) this.toast = { text: why ? `gone: ${why}` : 'gone', until: now + TOAST_MS }
      this.note(now, slot, `gone${why ? ` (${why})` : ''}: ${st.item.from}`)
      return true
    }
    return false
  }

  /** Feed the mock source's due items in (call once per frame). */
  tick(now: number) {
    if (this.feed) for (const it of this.feed.due(now)) this.add(it)
    if (this.talking && now - this.talking.since > TALK_MAX_MS) this.talkEnd()
    // No transcript within a while of the hold starting: stop waiting for one.
    if (this.transcribing && now - this.transcribingSince > TALK_MAX_MS + 15000) this.transcribing = null
    if (this.toast && now > this.toast.until) this.toast = null
    if (this.later && now >= this.later.until) this.commitLater(now)
    if (this.splashUntil && now >= this.splashUntil) this.splashUntil = 0
    if (this.setup?.step === 'done' && now >= this.setup.until) this.setup = null
    for (const [slot, until] of this.flash) if (now >= until) this.flash.delete(slot)
    const w = this.working(now)
    if (this.wasWorking && !w) {
      const n = this.held()
      if (n) this.toast = { text: `focus paused ${GLYPH.mid} ${n} waiting`, until: now + TOAST_MS }
    }
    this.wasWorking = w
  }

  views(): SlotView[] {
    return this.slots.map(def => {
      const q = this.queue.get(def.id) ?? []
      return { def, anchor: this.anchor(def.id), pending: q.length, unseen: q.filter(s => !this.seen.has(s.item.id)).length }
    })
  }

  /** The item on the open card, if any. */
  current(): ItemState | null {
    const id = this.focus.focused
    return id ? this.queue.get(id)?.[0] ?? null : null
  }

  get open(): SlotDef | null {
    return this.slots.find(s => s.id === this.focus.focused) ?? null
  }

  /** A card pinned open from the away list (ring-only). */
  get pinnedCard() { return this.pinned }

  /** The away list is up: no face, no card. Swipes move its ◆. */
  get away() { return !this.lastPose && !this.open && !this.pinned }

  get isTalking() { return this.talking !== null }
  /** An answer waits behind "sending..." / "tap to undo". */
  get waiting() { return this.later !== null }

  /** Hold-to-talk is possible: a card with an item is open (on a queue card, "keep" / "skip"). */
  get canTalk() { return this.open !== null && this.current() !== null }

  private kind(slot: string) { return this.slots.find(s => s.id === slot)?.kind ?? 'chat' }

  // ── Options on the open card ──────────────────────────────────────────────

  /** Option labels and what each does, for the open card. */
  options(): { label: string; outcome: Outcome }[] {
    const st = this.current()
    return st ? this.optionsFor(st) : []
  }

  /** The options an item's card shows. */
  private optionsFor(st: ItemState): { label: string; outcome: Outcome }[] {
    const def = this.slots.find(s => s.id === st.item.slot)
    if (!def) return []
    if (def.kind === 'queue') return [{ label: 'keep', outcome: { do: 'approve' } }, { label: 'skip', outcome: { do: 'skip' } }]
    const send = (d: string) => ({ label: d, outcome: { do: 'send', text: d } as Outcome })
    const dismiss = { label: 'dismiss', outcome: { do: 'skip' } as Outcome }
    const choices = st.item.choices
    if (choices?.length) {
      // The source's own answers; what he said goes first (it may be one of them).
      const list = st.picked ? [st.picked, ...choices.filter(c => c !== st.picked)] : choices
      return [...list.map(send), dismiss]
    }
    const drafts = st.brief.drafts.length ? st.brief.drafts : st.item.fallback?.drafts ?? []
    return [...drafts.map(send), dismiss]
  }

  /** The open card's options, plus "back" on a card pinned from the away list. */
  private choicesWithBack(): { label: string; outcome: Outcome | null }[] {
    const o: { label: string; outcome: Outcome | null }[] = this.options()
    return this.pinned && this.focus.focused === this.pinned ? [...o, { label: 'back', outcome: null }] : o
  }

  selected(): number {
    const st = this.current()
    const id = st?.item.id ?? (this.pinned ? `pin:${this.pinned}` : null)
    if (this.selFor !== id) { this.sel = 0; this.selFor = id }
    return Math.min(this.sel, Math.max(0, this.choicesWithBack().length - 1))
  }

  /** Swipe: move the ◆ on the card, or in the away list. False when there is nothing to move. */
  move(dir: 1 | -1): boolean {
    if (this.inSetup) return true
    if (this.away) {
      // Skip slots with nothing waiting; with every slot empty, step through them all.
      const n = this.slots.length
      const waiting = this.views().map(v => v.pending > 0)
      let i = this.awaySel
      for (let k = 0; k < n; k++) {
        i = (i + dir + n) % n
        if (waiting[i]) break
      }
      this.awaySel = waiting.some(Boolean) ? i : (this.awaySel + dir + n) % n
      return true
    }
    const n = this.choicesWithBack().length
    if (!n) return false
    this.sel = (this.selected() + dir + n) % n
    return true
  }

  /** Tap: do the selected option; in setup, the step; in the away list, pin that card open. */
  tap(now: number): boolean {
    if (this.later) { this.cancelLater(now); return true }
    const s = this.setup
    if (s && s.step === 'aim') { if (this.onAim?.() ?? true) this.setupNext(now); return true }
    if (s && (s.step === 'look' || s.step === 'nod')) { this.setupNext(now); return true }
    if (this.away) {
      this.pinned = this.slots[this.awaySel].id
      return true
    }
    const o = this.choicesWithBack()[this.selected()]
    if (!o) return false
    if (!o.outcome) { this.unpin(now); return true }
    this.resolve(o.outcome, now)
    return true
  }

  /**
   * Close the open card now (double-tap; Jeff, Nov 27: "look away or
   * double-tap to close"). A pinned card goes back to the list; a Desk card
   * stays shut until its icon leaves the box, so it doesn't open again at once.
   */
  closeCard(now: number): boolean {
    if (this.talking || this.transcribing) return false
    if (this.pinned) { this.unpin(now); return true }
    const id = this.focus.focused
    if (!id) return false
    this.focus.force(null, now)
    this.shut = id
    return true
  }

  /** "back" on a pinned card: close it and leave the away list's ◆ on that slot. */
  private unpin(now: number) {
    const id = this.pinned
    this.pinned = null
    this.focus.force(null, now)
    if (id) this.awaySel = Math.max(0, this.slots.findIndex(s => s.id === id))
  }

  /**
   * Nod (yes) / "shake" (no: the X key; the head shake itself was dropped
   * Nov 27) on the open card, once it has been open a moment.
   * `force` skips that wait (the laptop's Y / X keys).
   */
  gesture(g: 'nod' | 'shake', now: number, force = false): boolean {
    if (!this.current() || this.talking) return false
    if (!force && this.focus.heldFor(now) < GESTURE_AFTER_MS) return false
    const opts = this.options()
    if (g === 'shake') this.resolve({ do: 'skip' }, now)
    else this.resolve(opts[this.selected()].outcome.do === 'skip' ? opts[0].outcome : opts[this.selected()].outcome, now)
    return true
  }

  /** Take the open card's first item off its queue with outcome `o`; the mock feed and any live source hear about it. */
  private resolve(o: Outcome, now: number) {
    const def = this.open, q = def && this.queue.get(def.id)
    const st = q?.shift()
    if (!def || !st) return
    this.finish(def, st, o, now)
  }

  /** An item is answered: log it, show what happened, tell its source. */
  private finish(def: SlotDef, st: ItemState, o: Outcome, now: number) {
    this.seen.delete(st.item.id)
    this.sel = 0
    this.selFor = null
    const what = o.do === 'send' ? `sent "${o.text}"` : o.do === 'approve' ? 'kept' : def.kind === 'queue' ? 'skipped' : 'dismissed'
    this.toast = { text: o.do === 'send' ? `sent to ${st.item.from}` : `${what}: ${firstWords(st.item.text)}`, until: now + TOAST_MS }
    this.note(now, def.id, `${what} (${st.item.from})`)
    this.feed?.report(st.item, o, now)
    this.onResolve?.(st.item, o)
  }

  // ── Glasses-only gestures (IMU) ───────────────────────────────────────────

  /**
   * Nod down / chin up from the glasses' IMU on the open card. Down sends the
   * selected reply (or keeps a queue item), up dismisses (or skips). Neither
   * goes out at once: the item leaves the card and waits SEND_GRACE_MS behind
   * "sending... tap to cancel", or UNDO_MS behind "tap to undo", so a misread
   * gesture costs one tap. A second gesture first lets the waiting one go.
   */
  imuGesture(g: ImuGesture, now: number): boolean {
    return this.answerLater(g === 'up' ? 'no' : 'yes', now)
  }

  /**
   * Webcam hand gestures on the open card (hands.ts): thumbs-up is yes, a
   * pointing-finger swipe is no. They go through the same wait as the IMU
   * gestures, and while "sending..." / "keeping..." waits, a swipe cancels it
   * (as a tap does). Returns false when there is no card to answer.
   */
  handGesture(g: 'thumb' | 'swipe', now: number): boolean {
    if (g === 'swipe' && this.later && this.later.o.do !== 'skip') { this.cancelLater(now); return true }
    return this.answerLater(g === 'thumb' ? 'yes' : 'no', now, true)
  }

  /** Yes (the selected reply, or keep) or no (dismiss / skip) on the open card, behind decideLater. */
  private answerLater(a: 'yes' | 'no', now: number, hand = false): boolean {
    const def = this.open, st = this.current()
    if (!def || !st || this.talking || this.inSetup) return false
    if (this.focus.heldFor(now) < GESTURE_AFTER_MS) return false
    const opts = this.options()
    const pick = opts[this.selected()]
    const o: Outcome = a === 'no' ? { do: 'skip' }
      : !pick || pick.outcome.do === 'skip' ? opts[0].outcome : pick.outcome
    this.decideLater(st, o, now, hand)
    return true
  }

  /**
   * Take `st` off its card and pass `o` on only after SEND_GRACE_MS ("sending...
   * / keeping... tap to cancel") or UNDO_MS for a skip ("tap to undo"). Used for
   * answers that could be misread: IMU gestures and spoken keep / skip.
   */
  private decideLater(st: ItemState, o: Outcome, now: number, hand = false) {
    if (this.later) this.commitLater(now)
    const q = this.queue.get(st.item.slot)
    const i = q ? q.indexOf(st) : -1
    if (!q || i < 0) return
    q.splice(i, 1)
    this.sel = 0
    this.selFor = null
    this.later = { slot: st.item.slot, st, o, until: now + (o.do === 'skip' ? UNDO_MS : SEND_GRACE_MS), hand }
  }

  /** What the waiting answer says on the hint row. */
  private laterLine(): string | null {
    const l = this.later
    if (!l) return null
    const cancel = l.hand ? 'swipe to cancel' : 'tap to cancel'
    if (l.o.do === 'send') return `sending to ${hudSafe(l.st.item.from)}... ${cancel}`
    if (l.o.do === 'approve') return `keeping... ${cancel}`
    return `${this.kind(l.slot) === 'queue' ? 'skipped' : 'dismissed'} ${GLYPH.mid} tap to undo`
  }

  private commitLater(now: number) {
    const l = this.later
    this.later = null
    const def = l && this.slots.find(s => s.id === l.slot)
    if (l && def) this.finish(def, l.st, l.o, now)
  }

  /** A tap during the line: the item goes back on top of its card, nothing was passed on. */
  private cancelLater(now: number) {
    const l = this.later!
    this.later = null
    this.queue.get(l.slot)?.unshift(l.st)
    this.toast = { text: l.o.do === 'skip' ? 'undone' : 'cancelled, nothing sent', until: now + TOAST_MS }
    this.note(now, l.slot, `${l.o.do === 'skip' ? 'undid dismiss' : 'cancelled'} (${l.st.item.from})`)
  }

  /** The hint row's notice: a waiting answer first, then a toast. */
  private notice(): string | null { return this.laterLine() ?? this.toast?.text ?? null }

  // ── Talking to Claude ─────────────────────────────────────────────────────

  /** Hold started on a chat card. True if the mic should open. */
  talkStart(now: number): boolean {
    const st = this.current()
    if (!st || !this.canTalk) return false
    this.talking = { id: st.item.id, since: now }
    return true
  }

  /** A hold with no speech service: say so, and point at what still works. */
  voiceOff(now: number) {
    this.toast = { text: `voice off ${GLYPH.mid} nod, swipe or tap`, until: now + TOAST_MS }
  }

  /** Hold released. True if the mic was open (so a transcript is coming). */
  talkEnd(): boolean {
    if (!this.talking) return false
    this.transcribing = this.talking.id
    this.transcribingSince = this.talking.since
    this.talking = null
    return true
  }

  /** What Jeff said, or that speech-to-text failed. Applies to the item the talk began on. */
  async speech(text: string | null, now: number, error?: string): Promise<void> {
    const recent = this.lastOpen && now - this.lastOpen.at < 60_000 ? this.lastOpen.id : null
    const id = this.transcribing ?? this.current()?.item.id ?? recent
    this.transcribing = null
    const st = id ? this.find(id) : null
    if (!st) return
    const said = hudSafe(text ?? '')
    if (!said) {
      this.toast = { text: error ? `no speech: ${error}` : "didn't catch that", until: now + TOAST_MS }
      return
    }
    // "three", "number 2, shorter": pick a numbered reply by voice (and maybe
    // rewrite it). Picking only moves the ◆; a nod or tap still sends it.
    const num = this.kind(st.item.slot) !== 'queue' ? pickNumber(said) : null
    if (num) return this.pickByNumber(st, num, said, now)
    // A queue card takes a word, not a conversation: no Claude, and it waits
    // behind "keeping... tap to cancel" / "tap to undo" in case it was misheard.
    if (this.kind(st.item.slot) === 'queue') {
      const d = queueWord(said)
      if (d) this.decideLater(st, { do: d }, now)
      else this.toast = { text: `heard "${firstWords(said)}": say keep or skip`, until: now + TOAST_MS }
      return
    }
    st.lastYou = said
    st.history.push({ who: 'you', text: said })
    const style = reviseStyle(said)
    // The draft to rewrite: the selected one if its card is open, else the first.
    const pick = this.focus.focused === st.item.slot ? this.options()[this.selected()] : undefined
    const drafts = st.brief.drafts.length ? st.brief.drafts : st.item.fallback?.drafts ?? []
    const draft = pick?.outcome.do === 'send' ? pick.outcome.text : drafts[0]
    if (style && draft && !st.item.choices?.length && this.kind(st.item.slot) === 'chat') return this.revise(st, draft, style, said)
    await this.ask(st, 'talk', said)
  }

  /** A spoken number on a reply card: select that reply, and rewrite it if a style word came with it. */
  private async pickByNumber(st: ItemState, num: { n: number; style: string | null }, said: string, now: number) {
    const sends = (this.current()?.item.id === st.item.id ? this.options() : this.optionsFor(st)).filter(o => o.outcome.do === 'send')
    const n = Math.min(sends.length, MAX_NUMBERED)
    if (num.n > n) {
      this.toast = { text: n ? `only ${n} ${n === 1 ? 'reply' : 'replies'}: say 1${n > 1 ? `-${n}` : ''}` : 'no replies to pick', until: now + TOAST_MS }
      return
    }
    const o = sends[num.n - 1].outcome
    const draft = o.do === 'send' ? o.text : ''
    if (num.style && !st.item.choices?.length && this.kind(st.item.slot) === 'chat') {
      st.lastYou = said
      st.history.push({ who: 'you', text: said })
      return this.revise(st, draft, num.style, said)
    }
    this.sel = num.n - 1
    this.selFor = st.item.id
    this.toast = { text: `${num.n} selected ${GLYPH.mid} nod or tap to send`, until: now + TOAST_MS }
  }

  /** "shorter", "warmer"...: rewrite one draft. It goes out only on a tap or nod, like any draft. */
  private async revise(st: ItemState, draft: string, style: string, said: string) {
    const def = this.slots.find(s => s.id === st.item.slot)
    st.brief.busy = true
    const r = await this.assist({
      kind: 'revise', slot: def?.label ?? st.item.slot, role: def?.role ?? '', from: st.item.from,
      text: st.item.text, history: st.history.slice(0, -1), utterance: said, draft,
    }).catch(e => ({ error: String(e) }))
    const online = 'summary' in r && r.drafts.length > 0
    const rewritten = online ? r.drafts[0] : localRevise(draft, style)
    const others = st.brief.drafts.length ? st.brief.drafts : st.item.fallback?.drafts ?? []
    st.brief = {
      summary: st.brief.summary || st.item.fallback?.summary || st.item.text,
      say: `${style}: ${online ? 'rewritten' : 'rewritten offline'}, nod to send`,
      drafts: [rewritten, ...others.filter(d => d !== rewritten)].slice(0, 3),
      busy: false,
      by: online ? 'claude' : 'offline',
      error: 'error' in r ? r.error : undefined,
    }
    st.history.push({ who: 'claude', text: `rewrote it ${style}: ${rewritten}` })
    this.sel = 0
    this.selFor = st.item.id
  }

  private find(id: string): ItemState | null {
    for (const q of this.queue.values()) for (const s of q) if (s.item.id === id) return s
    return null
  }

  private async ask(st: ItemState, kind: 'brief' | 'talk', utterance?: string) {
    const def = this.slots.find(s => s.id === st.item.slot)
    st.brief.busy = true
    const r = await this.assist({
      kind, slot: def?.label ?? st.item.slot, role: def?.role ?? '', from: st.item.from,
      text: st.item.text, history: kind === 'talk' ? st.history.slice(0, -1) : st.history, utterance,
      choices: st.item.choices,
    }).catch(e => ({ error: String(e) }))
    st.brief.busy = false
    const choices = st.item.choices
    if (kind === 'talk' && utterance && choices?.length) {
      const first = 'summary' in r ? r.drafts[0] : undefined
      st.picked = matchChoice(first ?? utterance, choices) ?? matchChoice(utterance, choices) ?? first ?? utterance
    }
    if ('summary' in r) {
      st.brief = { ...r, busy: false, by: 'claude' }
      if (r.say) st.history.push({ who: 'claude', text: r.say })
      if (kind === 'talk') { this.sel = 0; this.selFor = st.item.id }
      return
    }
    // Offline or failed: the mock's own summary, and what he said becomes the first draft.
    const fb = st.item.fallback
    const drafts = fb?.drafts ?? []
    st.brief = {
      summary: st.brief.summary || fb?.summary || st.item.text,
      say: '',
      drafts: utterance ? [utterance, ...drafts.filter(d => d !== utterance)].slice(0, 3) : st.brief.drafts.length ? st.brief.drafts : drafts,
      busy: false,
      by: 'offline',
      error: 'error' in r ? r.error : undefined,
    }
    if (kind === 'talk') { this.sel = 0; this.selFor = st.item.id }
  }

  private note(at: number, slot: string, text: string) {
    this.log.unshift({ at, slot, text })
    if (this.log.length > 40) this.log.pop()
  }

  // ── Frame ─────────────────────────────────────────────────────────────────

  /**
   * One HUD frame. Updates focus first, so an opening card shows on the same
   * frame. Without a face, the away list.
   */
  frame(pose: Pose | null, hud: HudModel, now: number): HudItem[] {
    this.iconSlot = null
    this.tick(now)
    this.lastPose = !!pose
    const was = this.view
    this.view = 'other'
    if (this.splashUntil) { this.handoff = null; return this.splashFrame() }
    if (this.setup) { this.handoff = null; return this.setupFrame(pose, hud, now) }
    if (this.arrange) { this.handoff = null; return this.arrangeFrame(pose, hud) }
    if (this.pinned) {
      this.handoff = null
      // Ring-only: the pinned card stays open whatever the head does.
      this.focus.force(this.pinned, now)
      const st = this.current()
      if (st) this.lastOpen = { id: st.item.id, at: now }
      if (st && this.focus.heldFor(now) >= SEEN_MS) this.seen.add(st.item.id)
      return this.card()
    }
    // The face came or went since the last frame: fly the rows to the icons, or back.
    const want = pose ? 'icons' : 'away'
    if (this.handoffMs > 0 && was !== 'other' && was !== want && !this.focus.focused) {
      this.handoff = { dir: pose ? 'in' : 'out', start: now, from: new Map(this.drawnAt) }
    }
    if (this.handoff) {
      const t = now - this.handoff.start
      if (t >= this.handoffMs || this.handoffMs <= 0) this.handoff = null
      else {
        this.view = want
        this.focus.update(null, now)
        return this.handoffFrame(pose, hud, t)
      }
    }
    if (!pose) {
      this.focus.update(null, now)
      this.view = 'away'
      const items = this.awayList()
      this.rows().forEach((r, id) => this.drawnAt.set(id, r))
      return items
    }

    const icons = this.slots.map(def => ({ def, at: projectToHud(pose, hud, this.anchor(def.id)) }))
    // Aiming is measured from the sight point (where he naturally looks), not the display centre.
    const s = this.sight
    const near = (at: { x: number; y: number } | null, bx: number, by: number) =>
      !!at && Math.abs(at.x - s.x) <= bx && Math.abs(at.y - s.y) <= by
    const box = hitBox(hud, this.hitDeg)
    // Only an icon that is drawn can be caught (not one on the bottom row, which gets an arrow).
    const hits = icons.filter(i => onDisplay(i.at) && near(i.at, box.x, box.y))
    const dist = (i: (typeof icons)[number]) => Math.hypot(i.at!.x - s.x, i.at!.y - s.y)
    let hit: string | null = hits.length ? hits.reduce((a, b) => (dist(b) < dist(a) ? b : a)).def.id : null
    // A card closed by double-tap stays shut until its icon leaves the box.
    if (this.shut) { if (hit === this.shut) hit = null; else this.shut = null }
    const open = this.focus.focused
    if (open && (hit === null || hit === open)) {
      const mine = icons.find(i => i.def.id === open)!
      hit = near(mine.at, KEEP_X, KEEP_Y) ? open : null
    }
    // Keep the card open while talking or waiting for the transcript.
    if (open && (this.talking || this.transcribing) && hit !== open) hit = open
    const focused = this.focus.update(hit, now)
    const st = this.current()
    if (st) this.lastOpen = { id: st.item.id, at: now }
    if (st && this.focus.heldFor(now) >= SEEN_MS) this.seen.add(st.item.id)
    if (focused) return this.card()
    this.view = 'icons'
    for (const def of this.slots) this.drawnAt.set(def.id, this.spot(pose, hud, def))

    const p = this.focus.pending(now)
    const items = this.cues(icons, box, p && { id: p.id, frac: p.ms / this.focus.dwellMs })
    const working = this.working(now)
    for (const v of this.views()) {
      // An arrow while anything waits there, read or not: a look isn't an answer
      // (Jeff, Nov 27: he looked at spark, looked away, and lost its direction).
      if (!v.pending) continue
      // Focus mode: only urgent items get an arrow while he works.
      if (working && !(this.queue.get(v.def.id) ?? []).some(st => this.isUrgent(st))) continue
      const it = indicator(pose, hud, v.anchor, v.def.label)
      if (it) items.push(it)
    }
    const held = working ? this.held() : 0
    const notice = this.notice()
    if (notice) items.push({ x: GAZE.x, y: rowY(HINT_ROW), text: truncate(notice, CARD_W) })
    else if (held) items.push({ x: GAZE.x, y: rowY(HINT_ROW), text: `focus ${GLYPH.mid} ${held} held` })
    return items
  }

  /**
   * Icons plus the two cues for opening one: the open zone as a box of four
   * corners (zoneMarks) while an icon is near, and a bar under the icon that
   * fills while it is held there. The corners go first so an icon wins a crowded
   * row (composeFrame drops the earlier item).
   */
  private cues(icons: { def: SlotDef; at: { x: number; y: number } | null }[], box: { x: number; y: number },
    hold: { id: string; frac: number } | null): HudItem[] {
    const items: HudItem[] = []
    const s = this.sight
    const close = icons.some(i => i.at && Math.abs(i.at.x - s.x) <= box.x * APPROACH && Math.abs(i.at.y - s.y) <= box.y * APPROACH)
    if (close || hold) items.push(...zoneMarks(box, s))
    items.push(...this.iconItems(icons))
    const at = hold && icons.find(i => i.def.id === hold.id)?.at
    if (hold && at) items.push({ x: at.x, y: at.y + LINE_H, text: holdBar(hold.frac), clip: true })
    return items
  }

  /** World-locked icons: "● repo (2)" waiting, "· repo" idle, "× repo" not linked, "★ repo" just linked. */
  private iconItems(icons: { def: SlotDef; at: { x: number; y: number } | null }[]): HudItem[] {
    const items: HudItem[] = []
    for (const { def, at } of icons) {
      // Off the drawn rows it is an edge arrow (indicator), not an icon.
      if (!at || !onDisplay(at)) continue
      items.push({ x: at.x, y: at.y, text: this.iconText(def), clip: true })
    }
    return items
  }

  private iconText(def: SlotDef): string {
    const n = this.queue.get(def.id)?.length ?? 0
    const linked = this.links.size === 0 || this.links.get(def.id)?.state === 'connected'
    return this.flash.has(def.id) ? `${GLYPH.star} ${def.label} linked`
      : n ? `${GLYPH.dot} ${def.label} (${n})`
        : linked ? `${GLYPH.mid} ${def.label}` : `${GLYPH.cross} ${def.label}`
  }

  /** Where a slot sits in the spatial view: its icon when it is on the display, else its edge arrow ("< chat"). */
  private spot(pose: Pose, hud: HudModel, def: SlotDef): Spot {
    const edge = indicator(pose, hud, this.anchor(def.id), def.label)
    if (!edge) {
      const at = projectToHud(pose, hud, this.anchor(def.id))!
      return { x: at.x, y: at.y, text: this.iconText(def) }
    }
    const w = textWidth(edge.text)
    return { x: edge.align === 'left' ? edge.x + w / 2 : edge.x, y: edge.y, text: edge.text }
  }

  /** Each slot's away-list row as a centred point for its icon text, keyed by slot id. */
  private rows(): Map<string, Pt> {
    const out = new Map<string, Pt>()
    this.slots.slice(0, HINT_ROW - 2).forEach((def, i) => {
      out.set(def.id, { x: LEFT + textWidth(this.iconText(def)) / 2, y: rowY(i + 2) })
    })
    return out
  }

  /**
   * A hand-off frame, `t` ms in: every slot's line between where it was drawn
   * and where it goes, eased and stepped (HANDOFF_STEP_MS), so on the glasses
   * the chat row slides left toward the chat icon, spark goes up, proxie goes
   * right. 'in' flies to the icons (or their edge arrows), 'out' back to the rows.
   */
  private handoffFrame(pose: Pose | null, hud: HudModel, t: number): HudItem[] {
    const h = this.handoff!
    const steps = Math.max(1, Math.round(this.handoffMs / HANDOFF_STEP_MS))
    const k = Math.min(steps - 1, Math.floor((t / this.handoffMs) * steps))
    const e = easeInOut(k / steps)
    const rows = this.rows()
    const items: HudItem[] = []
    for (const def of this.slots) {
      const row = rows.get(def.id)
      const to: Spot | null = h.dir === 'in'
        ? (pose ? this.spot(pose, hud, def) : null)
        : row ? { ...row, text: this.iconText(def) } : null
      if (!to) continue
      const from = h.from.get(def.id) ?? (h.dir === 'in' ? row : null) ?? to
      const at = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e }
      this.drawnAt.set(def.id, at)
      items.push({ x: at.x, y: at.y, text: to.text, clip: true })
    }
    return items
  }

  /** The Halo icon drawn with confirmed glyphs (assets/halo-icon.png, 12 x 12 blocks), and a status line. */
  splashFrame(): HudItem[] {
    const c = GAZE.x, u = 20
    const at = (b: number) => c + (b - 5.5) * u
    const items: HudItem[] = [
      ...[0.5, 5.5, 10.5].map(b => ({ x: at(b), y: rowY(1), text: GLYPH.dot })),
      { x: c, y: rowY(2), text: GLYPH.dash.repeat(6) },
      ...[0.5, 3, 8, 10.5].map(b => ({ x: at(b), y: rowY(3), text: GLYPH.dot })),
      { x: c, y: rowY(4), text: GLYPH.dash.repeat(6) },
      { x: c, y: rowY(5), text: GLYPH.dash.repeat(8) },
      { x: c, y: rowY(7), text: 'Halo' },
    ]
    if (this.splashLine) items.push({ x: c, y: rowY(HINT_ROW), text: truncate(this.splashLine, CARD_W) })
    return items
  }

  /** First-run setup, one instruction at a time. */
  private setupFrame(pose: Pose | null, hud: HudModel, now: number): HudItem[] {
    const s = this.setup!
    this.focus.update(null, now)
    const items: HudItem[] = []
    const mid = (r: number, text: string) => items.push({ x: GAZE.x, y: rowY(r), text: truncate(text, CARD_W) })
    if (s.step === 'done') {
      mid(3, s.skipped ? 'Setup skipped.' : 'All set.')
      mid(5, `nod or thumbs-up: yes ${GLYPH.mid} hold to talk`)
      mid(6, 'point and swipe away: no')
      return items
    }
    if (!pose) {
      mid(0, 'Halo setup')
      mid(3, 'Sit facing the laptop camera.')
      mid(HINT_ROW, 'hold to skip setup')
      return items
    }
    const of = this.nodStep ? 3 : 2
    if (s.step === 'aim') {
      mid(0, `Halo setup 1/${of}`)
      mid(3, 'Look at the middle of your laptop screen,')
      mid(4, 'then tap.')
      mid(HINT_ROW, 'hold to skip setup')
      return items
    }
    if (s.step === 'nod') {
      mid(0, `Halo setup 2/${of} ${GLYPH.mid} your nod`)
      mid(3, "Nod once, the way you'd say yes.")
      mid(4, 'Small is fine.')
      mid(HINT_ROW, `tap skips ${GLYPH.mid} hold to skip setup`)
      return items
    }
    const def = this.slots[s.i]
    const icons = this.slots.map(d => ({ def: d, at: projectToHud(pose, hud, this.anchor(d.id)) }))
    const mine = icons[s.i].at
    const box = hitBox(hud, this.hitDeg)
    const onIt = !!mine && Math.abs(mine.x - this.sight.x) <= box.x && Math.abs(mine.y - this.sight.y) <= box.y
    if (onIt) s.since ??= now
    else s.since = null
    items.push(...this.cues(icons, box, s.since === null ? null : { id: def.id, frac: (now - s.since) / this.focus.dwellMs }))
    if (s.since !== null && now - s.since >= this.focus.dwellMs) {
      this.toast = { text: `${GLYPH.star} ${def.label}`, until: now + 900 }
      this.setupNext(now)
      return this.setupFrame(pose, hud, now)
    }
    const arrow = indicator(pose, hud, this.anchor(def.id), def.label)
    if (arrow) items.push(arrow)
    mid(0, `Halo setup ${of}/${of} ${GLYPH.mid} find each icon`)
    const hint = this.toast ? this.toast.text : `look ${WAY[def.pos]}: ${def.label} (${s.i + 1}/${this.slots.length}) ${GLYPH.mid} tap skips`
    mid(HINT_ROW, hint)
    return items
  }

  /** The open card, head-locked: rows 0..HINT_ROW. */
  card(): HudItem[] {
    const def = this.open
    if (!def) return []
    const q = this.queue.get(def.id) ?? []
    const st = q[0]
    const items: HudItem[] = []
    const icon = this.cornerIcon && ICON_SLOTS.includes(def.id)
    this.iconSlot = icon ? def.id : null
    // Rows the corner icon reaches stop short of it.
    const right = (r: number) => (icon && r * LINE_H < ICON_BOX.y + ICON_BOX.h ? ICON_TEXT_RIGHT : LEFT + CARD_W)
    const line = (r: number, text: string, x = LEFT) => items.push({ x, y: rowY(r), text: truncate(text, right(r) - x), align: 'left' })
    // Text wrapped from row r0 on, narrower on the rows beside the icon, at
    // most n rows; '...' ends the last one when more is left.
    const para = (r0: number, text: string, n: number) => {
      const ls = wrapText(text, i => right(r0 + i) - LEFT)
      return ls.length > n ? [...ls.slice(0, n - 1), truncate(`${ls[n - 1]} ${ls[n]}`, right(r0 + n - 1) - LEFT)] : ls
    }
    const more = q.length > 1 ? `  1/${q.length}` : ''
    // "chat · Philippe · Telegram"; a slot whose sender names it starts with the sender: "JB Proxie · jeffxr.com".
    const who = st ? [st.item.from, st.item.via].filter(Boolean).map(w => hudSafe(w!)).join(` ${GLYPH.mid} `) : ''
    const header = !st ? def.label : def.nameFirst ? `${who}${more}` : `${def.label} ${GLYPH.mid} ${who}${more}`
    items.push({ x: GAZE.x, y: rowY(0), text: truncate(header, icon ? 2 * (right(0) - GAZE.x) : CARD_W) })

    if (!st) {
      line(2, 'Nothing waiting.')
      const last = this.log.find(l => l.slot === def.id)
      // Wrapped over the free rows (Jeff, Nov 27: it was cut at one row): two with "back" below, else four.
      if (last) para(3, `last: ${hudSafe(last.text)}`, this.pinned ? 2 : 4).forEach((l, i) => line(3 + i, l))
      if (this.pinned) line(5, `${GLYPH.diamond} back`)
      items.push({ x: GAZE.x, y: rowY(HINT_ROW), text: truncate(this.notice() ?? (this.pinned ? 'tap to go back' : 'look away or double-tap to close'), CARD_W) })
      return items
    }

    const opts = this.choicesWithBack()
    const sel = this.selected()
    let r = 1
    if (def.kind === 'queue') {
      for (const l of para(r, hudSafe(st.item.text), 3)) line(r++, l)
      if (st.item.meta) line(r++, hudSafe(st.item.meta))
      r = Math.max(r, 5) + 1
    } else {
      const b = st.brief
      // While Claude reads it, the item's own words (and "thinking" below).
      const summary = b.summary || (b.busy ? st.item.text : st.item.fallback?.summary ?? st.item.text)
      for (const l of para(r, hudSafe(summary), 2)) line(r++, l)
      r = 3
      if (this.talking) line(r, `${GLYPH.dot} listening... release to send`)
      else if (this.transcribing === st.item.id) line(r, `${GLYPH.mid} hearing you...`)
      else if (b.busy) line(r, `${GLYPH.mid} Claude is thinking...`)
      else if (b.say) line(r, `Claude: ${hudSafe(b.say)}`)
      else if (st.lastYou) line(r, `you: ${st.lastYou}`)
      r = 4
    }
    // Options: as many as fit above the hint row, the selected one always shown.
    const room = HINT_ROW - r
    const first = Math.max(0, Math.min(sel - room + 1, opts.length - room))
    // Replies are numbered 1 to MAX_NUMBERED so he can say "three" instead of
    // reading one out; more come after them, unnumbered, by swiping.
    const numbered = def.kind === 'queue' ? 0 : opts.filter(o => o.outcome?.do === 'send').length
    opts.slice(first, first + room).forEach((o, i) => {
      const k = first + i
      const mark = k === sel ? GLYPH.diamond : GLYPH.bullet
      const num = o.outcome?.do === 'send' && k < Math.min(numbered, MAX_NUMBERED) ? `${k + 1} ` : ''
      line(r + i, `${num}${mark} ${hudSafe(o.label)}`)
    })

    const imu = this.pinned && this.imuGestures
    const queue = def.kind === 'queue'
    const hint = this.notice()
      ?? (queue && this.talking ? `${GLYPH.dot} listening... say keep or skip`
        : queue && this.transcribing === st.item.id ? `${GLYPH.mid} hearing you...`
          : imu ? (queue ? 'nod down keep · chin up skip · tap' : 'nod down send · chin up dismiss · tap')
            : this.pinned ? (queue ? 'tap choose · hold, say keep or skip' : 'tap send · swipe next · hold to talk')
              : queue ? 'tap · nod keep · swipe skip · hold to say it'
                : 'tap send · swipe next · hold to talk · nod yes')
    items.push({ x: GAZE.x, y: rowY(HINT_ROW), text: truncate(hint, CARD_W) })
    return items
  }

  /** No face: what waits, one line per slot, so a glance from across the room still works. */
  /**
   * No face (no camera, tracking lost, or ring-only): every slot on one line
   * with what waits there, so a glance from across the room still works, and
   * the ring can swipe to one and tap it open.
   */
  awayList(): HudItem[] {
    const views = this.views()
    const n = views.reduce((k, v) => k + v.pending, 0)
    const items: HudItem[] = [{ x: GAZE.x, y: rowY(0), text: n ? `roam ${GLYPH.mid} ${n} waiting` : `roam ${GLYPH.mid} nothing waiting` }]
    views.slice(0, HINT_ROW - 2).forEach((v, i) => {
      const it = this.queue.get(v.def.id)![0]?.item
      const mark = i === this.awaySel ? GLYPH.diamond : v.pending ? GLYPH.dot : GLYPH.mid
      // "● events (3)  Confetti: ...": the same count in brackets as the icon it flies to.
      const what = it ? hudSafe(`${it.from}: ${it.text}`) : 'nothing waiting'
      const count = it ? ` (${v.pending})` : ''
      items.push({ x: LEFT, y: rowY(i + 2), text: truncate(`${mark} ${v.def.label}${count}  ${what}`, CARD_W), align: 'left' })
    })
    items.push({ x: GAZE.x, y: rowY(HINT_ROW), text: truncate(this.notice() ?? 'swipe to pick · tap to open', CARD_W) })
    return items
  }

  /** Laptop-side summary per slot, for the wall preview and the side panel. */
  describe(): { id: string; label: string; pending: number; unseen: number; top: string }[] {
    return this.views().map(v => {
      const st = this.queue.get(v.def.id)?.[0]
      return { id: v.def.id, label: v.def.label, pending: v.pending, unseen: v.unseen, top: st ? `${st.item.from}: ${st.item.text}` : '' }
    })
  }

  /** Width check used by the tests: every card line fits the display. */
  static fits(items: HudItem[]): boolean {
    return items.every(i => (i.align === 'left' ? i.x + textWidth(i.text) : i.x + textWidth(i.text) / 2) <= SCREEN_W)
  }
}

/**
 * Which fixed choice some words pick: an exact match ignoring case, or the one
 * choice named as a whole word ("yes, allow it" → Allow). Null when none or
 * several are named.
 */
export function matchChoice(words: string, choices: string[]): string | null {
  const w = words.trim().toLowerCase()
  const exact = choices.find(c => c.toLowerCase() === w)
  if (exact) return exact
  const named = choices.filter(c => new RegExp(`\\b${c.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(w))
  return named.length === 1 ? named[0] : null
}

/**
 * A spoken answer on a keep/skip card: "keep" (yes, add, save) or "skip" (no,
 * pass, next), or null when neither or both are said, the word is negated
 * ("don't skip it"), or it is not a short answer. Whisper adds punctuation and capitals ("Keep."), which are ignored.
 */
export function queueWord(said: string): 'approve' | 'skip' | null {
  // Curly apostrophes (Whisper writes "Don’t") count as straight ones.
  const w = said.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!w || w.split(' ').length > 4) return null
  // "don't skip it" / "not keep": a negated answer word is ambiguous, ask again.
  if (/\b(don't|dont|not|never)( \w+)? (keep|keeper|skip|add|save|pass|drop)\b/.test(w)) return null
  const keep = /\b(keep|keeper|yes|yeah|yep|add|save|sure)\b/.test(w)
  const skip = /\b(skip|no|nope|pass|next|drop|don't|nah)\b/.test(w)
  return keep === skip ? null : keep ? 'approve' : 'skip'
}

function firstWords(text: string, n = 4): string {
  const w = hudSafe(text).split(' ')
  return w.slice(0, n).join(' ') + (w.length > n ? '...' : '')
}

/** Replies numbered on a card (and so pickable by voice). */
export const MAX_NUMBERED = 3

const NUM_WORDS: Record<string, number> = {
  one: 1, first: 1, '1st': 1,
  two: 2, second: 2, '2nd': 2,
  three: 3, third: 3, '3rd': 3, tree: 3,
  four: 4, fourth: 4, '4th': 4, five: 5, fifth: 5, '5th': 5,
}
/** Whisper's mishearings that are ordinary words: a number only alone, or after "number" / "option" / "#". */
const NUM_IF_ALONE: Record<string, number> = { won: 1, to: 2, too: 2, free: 3, for: 4, fore: 4 }

/**
 * A spoken pick of a numbered reply: "3", "three", "number three", "the third
 * one", "#3", "option 2", "pick two", with an optional style word after it
 * ("3, shorter", "two warmer" → that reply, rewritten). Null for anything
 * else, so "3 pm works for me" is a reply, not a pick: after the number only a
 * style word, "one" / "please" or nothing may follow.
 */
export function pickNumber(said: string): { n: number; style: string | null } | null {
  const w = said.toLowerCase().replace(/#\s*/g, 'number ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  let i = 0
  while (i < w.length && /^(pick|choose|select|use|take|go|with|send|the|reply|draft|answer|okay|ok|um|uh)$/.test(w[i])) i++
  const prefixed = i < w.length && /^(number|option|no)$/.test(w[i]) && i + 1 < w.length
  if (prefixed) i++
  const tok = w[i]
  if (!tok) return null
  let n = /^\d$/.test(tok) ? Number(tok) : NUM_WORDS[tok]
  const rest = w.slice(i + 1).filter(x => !/^(one|please|then|but|and|make|it|a|bit|little)$/.test(x)).join(' ')
  if (n === undefined && tok in NUM_IF_ALONE && (prefixed || (i === 0 && w.length === 1))) n = NUM_IF_ALONE[tok]
  if (!n) return null
  // "the first" alone is fine; a bare "one" with other words ("one more thing") is not a pick.
  if (!rest) return { n, style: null }
  const style = reviseStyle(rest)
  return style ? { n, style } : null
}

/**
 * A spoken style change for the selected draft ("shorter", "make it warmer",
 * "a bit more formal"), or null. Only short phrases count, so a reply that
 * merely contains one of the words is not taken as an edit.
 */
export function reviseStyle(said: string): string | null {
  const w = said.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!w || w.split(' ').length > 5) return null
  const styles: [string, RegExp][] = [
    ['shorter', /\b(shorter|shorten|briefer|trim it|less words)\b/],
    ['longer', /\b(longer|more detail|expand it)\b/],
    ['warmer', /\b(warmer|friendlier|nicer|kinder|softer)\b/],
    ['more formal', /\b(formal|formally|professional|politer|more polite)\b/],
    ['more casual', /\b(casual|relaxed|less formal)\b/],
    ['firmer', /\b(firmer|more direct|blunter)\b/],
  ]
  // "less formal" is casual, not formal.
  if (/\bless formal\b/.test(w)) return 'more casual'
  return styles.find(([, re]) => re.test(w))?.[0] ?? null
}

/** Without Claude: a plain rewrite so the demo still shows the edit. */
export function localRevise(draft: string, style: string): string {
  const d = draft.trim().replace(/[.!]+$/, '')
  switch (style) {
    case 'shorter': {
      // The shortest clause that still says something, else the first part of it.
      const parts = d.split(/[,;:]|\band\b|\bbut\b/).map(x => x.trim()).filter(x => x.split(' ').length >= 2)
      const best = parts.filter(x => x.length < d.length).sort((a, b) => a.length - b.length)[0]
      const out = best ?? d.split(' ').slice(0, Math.max(2, Math.ceil(d.split(' ').length * 0.6))).join(' ')
      return out.charAt(0).toUpperCase() + out.slice(1)
    }
    case 'warmer': return /^thanks\b/i.test(d) ? `${d.replace(/^thanks\b/i, 'Thanks so much')}!` : `${d}, thanks so much!`
    case 'more formal': return `${d.replace(/\bcan't\b/gi, 'cannot').replace(/\bI'm\b/g, 'I am').replace(/\bit's\b/gi, 'it is').replace(/\bdon't\b/gi, 'do not')}. Thank you.`
    case 'more casual': return `Sure, ${d.charAt(0).toLowerCase()}${d.slice(1)}`
    case 'firmer': return `${d.replace(/\b(maybe|perhaps|I think|just)\s+/gi, '')}.`
    case 'longer': return `${d}. Let me know if that works for you.`
    default: return d
  }
}
