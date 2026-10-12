/**
 * The glasses display: one full-screen text container, driven safely.
 *
 * Three rules, all learned on device:
 *
 * 1. CREATE SMALL. `createStartUpPageContainer` with a 1048-byte opening frame
 *    left the app with NO events at all — not even taps — while the same code
 *    creating with 279 bytes worked perfectly. The page apparently never
 *    existed, and on this host a missing startup page stops event delivery.
 *    So: always create with a short seed string, then send real frames through
 *    `push()`, which is a different call with different limits.
 *
 * 2. ONE BRIDGE CALL AT A TIME. Conference Confetti's glasses.ts records that
 *    "a rebuildPageContainer in flight makes the host unreliable for other
 *    bridge calls". Frames are therefore single-flighted and DROPPED rather
 *    than queued — at ~6fps there is no value in a backlog of stale frames.
 *
 * 3. TRACK THE PREVIOUS LENGTH. textContainerUpgrade replaces the range
 *    [0, contentLength), so contentLength must be the length of what is
 *    currently on screen, not of the new content.
 *
 * Copied from the headgames repo (src/g2/display.ts). Local change: push()
 * returns a PushResult instead of a boolean, so the tracker can tell an
 * unchanged frame from a failed one.
 *
 * NOTE on scope: IMU control calls are deliberately NOT taken through this
 * lock. That is how the working device build behaves, and preserving proven
 * behaviour beat theoretical tidiness. If glasses updates ever start
 * misbehaving around arming, sharing the lock is the first thing to try.
 */
import {
  CreateStartUpPageContainer,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import { SCREEN_W, SCREEN_H } from '../shared/hud'

/** Why a push did or did not reach the glasses. */
export type PushResult = 'ok' | 'same' | 'busy' | 'fail'

export type DisplayOptions = {
  containerId?: number
  containerName?: string
  /** Short string used for the initial create. Keep it well under 300 bytes. */
  seed?: string
}

export class Display {
  private bridge: EvenAppBridge
  private id: number
  private name: string
  private busy = false
  private onScreenLen = 0
  private lastPushed = ''

  createStatus = '-'
  pushOk = 0
  pushFail = 0
  failStreak = 0
  private frameStamps: number[] = []

  constructor(bridge: EvenAppBridge, opts: DisplayOptions = {}) {
    this.bridge = bridge
    this.id = opts.containerId ?? 1
    this.name = opts.containerName ?? 'screen'
  }

  private container(content: string): TextContainerProperty {
    return new TextContainerProperty({
      xPosition: 0, yPosition: 0, width: SCREEN_W, height: SCREEN_H,
      borderWidth: 0, paddingLength: 0,
      containerID: this.id, containerName: this.name,
      content,
      isEventCapture: 1,
    })
  }

  /** Rule 1: create with a small seed, never with a full frame. */
  async create(seed = 'loading...'): Promise<number> {
    const created = await this.bridge.createStartUpPageContainer(
      new CreateStartUpPageContainer({
        containerTotalNum: 1,
        textObject: [this.container(seed)],
      })
    )
    this.onScreenLen = seed.length
    this.lastPushed = seed
    this.createStatus = `${created} ${created === 0 ? '(ok)' : '(1=badparam 2=oversize 3=oom)'}`
    return created as number
  }

  /** Push a frame. Skips if unchanged, refuses if a call is already in flight. */
  async push(content: string, force = false): Promise<PushResult> {
    if (this.busy) return 'busy'
    if (!force && content === this.lastPushed) return 'same'
    this.busy = true
    try {
      const ok = await this.bridge.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: this.id, containerName: this.name,
          contentOffset: 0, contentLength: this.onScreenLen,
          content,
        })
      )
      if (ok) {
        this.onScreenLen = content.length
        this.lastPushed = content
        this.pushOk++
        this.failStreak = 0
        this.frameStamps.push(Date.now())
        return 'ok'
      }
      this.pushFail++
      this.failStreak++
      return 'fail'
    } catch {
      this.pushFail++
      this.failStreak++
      return 'fail'
    } finally {
      this.busy = false
    }
  }

  /** Repeated push failures usually mean the host lost our container. */
  async resync(content: string): Promise<boolean> {
    if (this.busy) return false
    this.busy = true
    try {
      await this.bridge.rebuildPageContainer(
        new RebuildPageContainer({
          containerTotalNum: 1,
          textObject: [this.container(content)],
        })
      )
      this.onScreenLen = content.length
      this.lastPushed = content
      this.failStreak = 0
      return true
    } catch {
      return false
    } finally {
      this.busy = false
    }
  }

  /** Measured frames per second over the last 2s. ~6fps is the observed ceiling. */
  fps(): number {
    const now = Date.now()
    this.frameStamps = this.frameStamps.filter(t => now - t < 2000)
    if (this.frameStamps.length < 2) return 0
    const span = (now - this.frameStamps[0]) / 1000
    return span > 0 ? this.frameStamps.length / span : 0
  }
}
