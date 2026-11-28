/**
 * The glasses display: one full-screen text container, driven safely, and
 * optionally one fixed image container (showImage) for the Halo card's icon.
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
 * Copied from the headgames repo (src/g2/display.ts). Local changes: push()
 * returns a PushResult instead of a boolean, so the tracker can tell an
 * unchanged frame from a failed one; an optional context menu (`menu`) goes on
 * the create and on every rebuild, because a rebuild without it drops our
 * items (conferences app, device-confirmed).
 *
 * NOTE on scope: IMU control calls are deliberately NOT taken through this
 * lock. That is how the working device build behaves, and preserving proven
 * behaviour beat theoretical tidiness. If glasses updates ever start
 * misbehaving around arming, sharing the lock is the first thing to try.
 */
import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  MenuContainerProperty,
  MenuItemProperty,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import { SCREEN_W, SCREEN_H } from '../shared/hud'

/** Why a push did or did not reach the glasses. */
export type PushResult = 'ok' | 'same' | 'busy' | 'fail'

/** A fixed image container beside the text one (the Halo card's corner icon). */
export type ImageBox = { x: number; y: number; w: number; h: number }

const IMAGE_ID = 2
const IMAGE_NAME = 'icon'

export type DisplayOptions = {
  containerId?: number
  containerName?: string
  /** Short string used for the initial create. Keep it well under 300 bytes. */
  seed?: string
  /**
   * Our items in the glasses' context menu (tap, then hold). The OS adds
   * "Display off" above them and "Brightness" and "Close" below. At most 10,
   * names at most 32 UTF-8 bytes, ids non-zero and unique.
   */
  menu?: { name: string; id: number }[]
}

/**
 * Layer order once the page has the icon's image container (higher draws in
 * front: on the G2 the image at 2 covered text at 1). The text is in front
 * since Nov 27: a cleared icon is a black square, and in front it hid what
 * Halo draws there between cards ("events >"). The card keeps its own text
 * clear of the icon. If the G2 then hides the icon behind the text layer's
 * background, swap these two back.
 */
const Z_TEXT = 2, Z_IMAGE = 1

export class Display {
  private bridge: EvenAppBridge
  private id: number
  private name: string
  private busy = false
  private onScreenLen = 0
  private lastPushed = ''
  /** The image container this page has, once showImage() added it. */
  private image: ImageBox | null = null
  /** The context menu, re-sent with every create and rebuild (omitting it clears it). */
  private menu: MenuContainerProperty | undefined

  createStatus = '-'
  pushOk = 0
  pushFail = 0
  failStreak = 0
  private frameStamps: number[] = []

  constructor(bridge: EvenAppBridge, opts: DisplayOptions = {}) {
    this.bridge = bridge
    this.id = opts.containerId ?? 1
    this.name = opts.containerName ?? 'screen'
    this.menu = opts.menu?.length
      ? new MenuContainerProperty({ menuItems: opts.menu.map(m => new MenuItemProperty({ itemName: m.name, itemID: m.id })) })
      : undefined
  }

  /**
   * New labels for our context-menu items (e.g. "Save arrangement" while
   * arranging). The menu only changes with a page rebuild, so this rebuilds
   * the page as it is (the text, and the image container if it has one; its
   * bitmap has to be sent again after). One bridge call, like push().
   */
  async setMenu(items: { name: string; id: number }[]): Promise<'ok' | 'busy' | 'fail'> {
    if (this.busy) return 'busy'
    this.busy = true
    try {
      this.menu = items.length
        ? new MenuContainerProperty({ menuItems: items.map(m => new MenuItemProperty({ itemName: m.name, itemID: m.id })) })
        : undefined
      const ok = await this.bridge.rebuildPageContainer(
        new RebuildPageContainer({
          containerTotalNum: this.image ? 2 : 1,
          textObject: [this.container(this.lastPushed)],
          ...(this.image ? { imageObject: [this.imageContainer(this.image)] } : {}),
          ...this.menuPart(),
        })
      )
      this.onScreenLen = this.lastPushed.length
      return ok ? 'ok' : 'fail'
    } catch {
      return 'fail'
    } finally {
      this.busy = false
    }
  }

  /** `menuObject` for a create or rebuild, or nothing when there is no menu. */
  private menuPart() { return this.menu ? { menuObject: this.menu } : {} }

  private container(content: string): TextContainerProperty {
    return new TextContainerProperty({
      xPosition: 0, yPosition: 0, width: SCREEN_W, height: SCREEN_H,
      borderWidth: 0, paddingLength: 0,
      containerID: this.id, containerName: this.name,
      content,
      isEventCapture: 1,
      // zOrderIndex goes on every container or on none (SDK rule).
      ...(this.image ? { zOrderIndex: Z_TEXT } : {}),
    })
  }

  private imageContainer(b: ImageBox): ImageContainerProperty {
    return new ImageContainerProperty({
      xPosition: b.x, yPosition: b.y, width: b.w, height: b.h,
      containerID: IMAGE_ID, containerName: IMAGE_NAME, zOrderIndex: Z_IMAGE,
    })
  }

  /** The page has an image container (a resync takes it away again). */
  get hasImage(): boolean { return this.image !== null }

  /**
   * Show an encoded image (PNG bytes) in a fixed image container at `box`.
   * The first call rebuilds the page with the text container plus the image
   * container (once per session; the text is put back as it was), later calls
   * only send the new bitmap. One bridge call at a time, like push().
   * Returns 'fail' with the reason in lastImageError.
   */
  async showImage(png: number[], box: ImageBox): Promise<'ok' | 'busy' | 'fail'> {
    if (this.busy) return 'busy'
    this.busy = true
    try {
      if (!this.image) {
        this.image = box
        const ok = await this.bridge.rebuildPageContainer(
          new RebuildPageContainer({
            containerTotalNum: 2,
            textObject: [this.container(this.lastPushed)],
            imageObject: [this.imageContainer(box)],
            ...this.menuPart(),
          })
        )
        if (!ok) { this.image = null; this.lastImageError = 'rebuild refused'; return 'fail' }
        this.onScreenLen = this.lastPushed.length
      }
      const r = ImageRawDataUpdateResult.normalize(await this.bridge.updateImageRawData(
        new ImageRawDataUpdate({ containerID: IMAGE_ID, containerName: IMAGE_NAME, imageData: png })
      ))
      if (ImageRawDataUpdateResult.isSuccess(r)) { this.lastImageError = ''; return 'ok' }
      this.lastImageError = String(r)
      return 'fail'
    } catch (e) {
      this.lastImageError = String(e).slice(0, 80)
      return 'fail'
    } finally {
      this.busy = false
    }
  }

  lastImageError = ''

  /** Rule 1: create with a small seed, never with a full frame. */
  async create(seed = 'loading...'): Promise<number> {
    const created = await this.bridge.createStartUpPageContainer(
      new CreateStartUpPageContainer({
        containerTotalNum: 1,
        textObject: [this.container(seed)],
        ...this.menuPart(),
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
      // Text only: an image container comes back on the next showImage().
      this.image = null
      await this.bridge.rebuildPageContainer(
        new RebuildPageContainer({
          containerTotalNum: 1,
          textObject: [this.container(content)],
          ...this.menuPart(),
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
