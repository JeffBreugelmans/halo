import { describe, expect, it, vi } from 'vitest'
import { normalize, rotationFromEuler, sub, yawPitchFromDir, type Pose, type Vec3 } from '../shared/math'
import { GLYPH, composeFrame, layoutFrame, rowY } from '../shared/hud'
import type { AssistRequest } from '../shared/protocol'
import { projectToHud, screenPoint, type HudModel, type ScreenSetup } from './geometry'
import { DWELL_MS, GESTURE_AFTER_MS, HANDOFF_MS, HANDOFF_STEP_MS, HIT_DEG, Halo, easeInOut, PAUSE_MS, hitBox, holdBar, queueWord, sightPoint, RELEASE_MS, SEEN_MS, SEND_GRACE_MS, SPLASH_MS, UNDO_MS, localRevise, matchChoice, pickNumber, reviseStyle, type AssistFn } from './halo'
import { FILM_FOCUS, FILM_SCRIPT, MockFeed, SCRIPT, SCRIPTS, SLOTS, followUp, scriptById, type HaloItem } from './haloSources'
import { HeadGestures } from './gesture'

const hud: HudModel = { hfovDeg: 25, aim: { yaw: 0, pitch: 0, roll: 0 }, eyeOffset: [0, 0, 0] }
const screen: ScreenSetup = { widthCm: 30, cameraAboveTopCm: 1, pxW: 1920, pxH: 1080 }
const EYE: Vec3 = [0, -10, 55]

/** A head at EYE pointing its nose at `p`. */
const lookAt = (p: Vec3): Pose => {
  const { yaw, pitch } = yawPitchFromDir(normalize(sub(p, EYE)))
  return { R: rotationFromEuler({ yaw, pitch, roll: 0 }), t: EYE }
}
const laptop = () => lookAt(screenPoint(screen, screen.pxW / 2, screen.pxH / 2))

const offline: AssistFn = async () => ({ offline: true })
const flush = () => new Promise(r => setTimeout(r, 0))

const item = (slot: string, over: Partial<HaloItem> = {}): HaloItem => ({
  id: `${slot}-1`, slot, from: 'Philippe', text: 'Are we still on for Thursday? 3 or 5 pm.', at: 0,
  fallback: { summary: 'Philippe asks about Thursday, 3 or 5 pm.', drafts: ['Yes, 3 pm works', '5 pm is better'] }, ...over,
})

function setup(assist: AssistFn = offline) {
  const h = new Halo(assist, null)
  h.layout(screen, 10)
  return h
}

/** Run frames every 50 ms from t0 to t1, looking with `pose`. Returns the last composed frame. */
function run(h: Halo, pose: Pose | null, t0: number, t1: number): string {
  let text = ''
  for (let t = t0; t <= t1; t += 50) text = composeFrame(h.frame(pose, hud, t))
  return text
}

/** Open the card of `slot`, starting at t; returns the time it has been open for at least SEEN_MS. */
function open(h: Halo, slot: string, t = 0): number {
  const end = t + DWELL_MS + SEEN_MS + 100
  run(h, lookAt(h.anchor(slot)), t, end)
  return end
}

describe('halo layout', () => {
  it('puts one icon each side of the monitor and three above it', () => {
    const h = setup()
    const tl = screenPoint(screen, 0, 0), br = screenPoint(screen, screen.pxW, screen.pxH)
    expect(h.anchor('chat')[0]).toBeLessThan(tl[0])
    expect(h.anchor('web')[0]).toBeGreaterThan(br[0])
    for (const id of ['repo', 'spark', 'events']) expect(h.anchor(id)[1]).toBeGreaterThan(tl[1])
    const xs = ['repo', 'spark', 'events'].map(id => h.anchor(id)[0])
    expect(xs[0]).toBeLessThan(xs[1])
    expect(xs[1]).toBeLessThan(xs[2])
  })
})

describe('halo open zone', () => {
  /** Look at `slot`'s icon but turn `short` degrees less far out (back toward the laptop). */
  const shortOf = (h: Halo, slot: string, short: number): Pose => {
    const { yaw, pitch } = yawPitchFromDir(normalize(sub(h.anchor(slot), EYE)))
    return { R: rotationFromEuler({ yaw: yaw - Math.sign(yaw) * short, pitch, roll: 0 }), t: EYE }
  }

  it('is in degrees: about 113 px each way for 5° at a 25° FOV (a square), and scales with the FOV', () => {
    const b = hitBox(hud, 5)
    expect(b.x).toBeCloseTo(113.6, 0)
    expect(b.y).toBe(b.x)
    expect(hitBox({ ...hud, hfovDeg: 35 }, 5).x).toBeLessThan(b.x)
  })

  it('opens a side icon when the head turns 2.5° short of it, and a 2° zone does not', () => {
    const h = setup()
    h.add(item('chat'))
    expect(h.hitDeg).toBe(HIT_DEG)
    expect(run(h, shortOf(h, 'chat', 2.5), 0, DWELL_MS + 100)).toContain('Philippe')
    const tight = setup()
    tight.hitDeg = 2
    tight.add(item('chat'))
    expect(run(tight, shortOf(tight, 'chat', 2.5), 0, DWELL_MS + 100)).not.toContain('Philippe')
  })

  it('sightPoint: the display centre without a sight line, lower for a sight line below the display, clamped on screen', () => {
    expect(sightPoint(hud, null)).toEqual({ x: 288, y: 144 })
    const low = sightPoint(hud, { yaw: 0, pitch: -2 })
    expect(low.x).toBeCloseTo(288, 5)
    expect(low.y).toBeGreaterThan(144 + 40)
    expect(sightPoint(hud, { yaw: 0, pitch: -25 }).y).toBe(7 * 27 + 13.5) // row 7, an icon there is still drawn
  })

  it('opens where the sight line falls, not at the display centre', () => {
    const h = setup()
    h.add(item('chat'))
    // He looks 6° right of the head axis (the zone is ±4.2°; up or down that far hits sightPoint's clamps).
    h.sight = sightPoint(hud, { yaw: 6, pitch: 0 })
    // Head axis straight at the icon: it sits at the display centre, outside the zone now.
    const { yaw, pitch } = yawPitchFromDir(normalize(sub(h.anchor('chat'), EYE)))
    expect(run(h, { R: rotationFromEuler({ yaw, pitch, roll: 0 }), t: EYE }, 0, DWELL_MS + 100)).not.toContain('Philippe')
    // Head 6° to the left, so the icon lies along his sight line: it opens.
    const g = setup()
    g.add(item('chat'))
    g.sight = h.sight
    expect(run(g, { R: rotationFromEuler({ yaw: yaw - 6, pitch, roll: 0 }), t: EYE }, 0, DWELL_MS + 100)).toContain('Philippe')
  })

  it('places the top corner icons straight above the side ones, level with the top one', () => {
    const h = setup()
    expect(h.anchor('repo')[0]).toBeCloseTo(h.anchor('chat')[0], 6)
    expect(h.anchor('events')[0]).toBeCloseTo(h.anchor('web')[0], 6)
    expect(h.anchor('repo')[1]).toBeCloseTo(h.anchor('spark')[1], 6)
    expect(h.anchor('events')[1]).toBeCloseTo(h.anchor('spark')[1], 6)
  })

  it('shows the zone as a box of four corners near an icon, and a bar under it that fills during the hold', () => {
    const h = setup()
    h.add(item('chat'))
    // Working on the laptop: no box, nothing to fill.
    const idle = run(h, laptop(), 0, 200)
    expect(idle).not.toMatch(/[┌┐└┘]/)
    // Turned 2° short of the chat icon: inside the zone. Box, icon, empty bar...
    const pose = shortOf(h, 'chat', 2)
    const start = run(h, pose, 300, 300)
    const rows = start.split('\n')
    const top = rows.findIndex(r => r.includes('┌')), bottom = rows.findIndex(r => r.includes('└'))
    const icon = rows.findIndex(r => r.includes(`${GLYPH.dot} chats (1)`))
    expect(rows[top]).toMatch(/┌\s+┐/)
    expect(rows[bottom]).toMatch(/└\s+┘/)
    expect(top).toBeLessThan(icon)
    expect(bottom).toBeGreaterThan(icon + 1) // the bar's row (icon + 1) sits inside the box
    expect(rows[icon + 1]).toContain(holdBar(0))
    // The box is the zone: ±4.2° at a 25° FOV is ±95 px.
    const box = hitBox(hud, HIT_DEG)
    const glyphs = layoutFrame(start)
    const tl = glyphs.find(g => g.ch === '┌')!, tr = glyphs.find(g => g.ch === '┐')!
    expect(tr.x - tl.x).toBeGreaterThan(box.x * 2 - 40)
    expect(tr.x - tl.x).toBeLessThan(box.x * 2 + 10)
    // ...that fills (row under the icon), then the card opens.
    expect(run(h, pose, 350, 800)).toContain(holdBar(500 / DWELL_MS))
    expect(run(h, pose, 300 + DWELL_MS * 0.6 + 50, 300 + DWELL_MS + 50)).toContain('Philippe')
  })

  it('holdBar fills in five steps with confirmed glyphs', () => {
    expect(holdBar(0)).toBe('· · · · ·')
    expect(holdBar(0.45)).toBe('• • · · ·')
    expect(holdBar(1.2)).toBe('• • • • •')
  })
})

describe('halo icons and arrows', () => {
  it('points an edge arrow at a slot while something waits there, after a look too, and drops it once answered', () => {
    const h = setup()
    h.add(item('chat'))
    const before = run(h, laptop(), 0, 200)
    expect(before).toContain('< chat')
    // Read it, look away without answering: the arrow stays.
    let t = open(h, 'chat', 300)
    let after = run(h, laptop(), t, t + RELEASE_MS + 300)
    expect(h.open).toBeNull()
    expect(after).toContain('< chat')
    // Answer it: the arrow goes.
    t = open(h, 'chat', t + RELEASE_MS + 400)
    expect(h.tap(t)).toBe(true)
    after = run(h, laptop(), t, t + RELEASE_MS + 300)
    expect(after).not.toContain('< chat')
  })

  it('draws an icon or its edge arrow, never both: the bottom row gets the arrow', () => {
    const h = setup()
    h.add(item('chat'))
    const { yaw, pitch } = yawPitchFromDir(normalize(sub(h.anchor('chat'), EYE)))
    // Tip the head up until the chat icon falls on the bottom row (row 9).
    let pose: Pose | null = null
    for (let up = 0; up < 25 && !pose; up += 0.1) {
      const p: Pose = { R: rotationFromEuler({ yaw, pitch: pitch + up, roll: 0 }), t: EYE }
      const at = projectToHud(p, hud, h.anchor('chat'))
      if (at && at.y >= 9 * 27 && at.y < 10 * 27) pose = p
    }
    expect(pose).not.toBeNull()
    const text = run(h, pose!, 0, 300)
    expect(text).toContain('v chat')
    expect(text).not.toContain(`${GLYPH.dot} chat`)
  })

  it('a restart ends a setup in progress (preview, film take)', () => {
    const h = setup()
    h.startSetup()
    expect(h.inSetup).toBe(true)
    h.reset(0)
    expect(h.inSetup).toBe(false)
  })

  it('double-tap closes the card, which stays shut until the icon leaves the box', () => {
    const h = setup()
    h.add(item('chat'))
    let t = open(h, 'chat')
    expect(h.open?.id).toBe('chat')
    expect(composeFrame(h.card())).toContain('chats · Philippe')
    expect(h.closeCard(t)).toBe(true)
    // Still looking straight at the icon, well past the dwell: no card.
    const still = run(h, lookAt(h.anchor('chat')), t, t + DWELL_MS * 3)
    expect(h.open).toBeNull()
    expect(still).not.toContain('chats · Philippe')
    // Look away, then back: it opens again.
    t += DWELL_MS * 3
    run(h, laptop(), t, t + 300)
    open(h, 'chat', t + 400)
    expect(h.open?.id).toBe('chat')
    // Nothing open: nothing to close.
    const g = setup()
    expect(g.closeCard(0)).toBe(false)
  })

  it('shows a pending count on the icon you are near', () => {
    const h = setup()
    h.add(item('chat'))
    h.add(item('chat', { id: 'chat-2' }))
    // Slightly off the icon: close enough to see it, not enough to open it.
    const a = h.anchor('chat')
    const text = run(h, lookAt([a[0] + 6, a[1] + 4, 0]), 0, 400)
    expect(text).toContain(`${GLYPH.dot} chats (2)`)
    expect(h.open).toBeNull()
  })
})

describe('halo chat card', () => {
  it('opens on dwell, shows the summary and drafts, and closes when you look away', async () => {
    const h = setup()
    h.add(item('chat'))
    await flush()
    const text = run(h, lookAt(h.anchor('chat')), 0, DWELL_MS + 100)
    expect(h.open?.id).toBe('chat')
    expect(text).toContain('chats · Philippe')
    expect(text).toContain('Philippe asks about Thursday')
    expect(text).toContain(`${GLYPH.diamond} Yes, 3 pm works`)
    expect(text).toContain(`${GLYPH.bullet} 5 pm is better`)
    expect(text).toContain(`${GLYPH.bullet} dismiss`)
    expect(text).toContain('hold to talk')
    run(h, laptop(), 400, 400 + RELEASE_MS + 200)
    expect(h.open).toBeNull()
  })

  it('shows the item itself while Claude is still reading it', () => {
    const h = setup(() => new Promise(() => {}))
    h.add(item('chat'))
    const text = run(h, lookAt(h.anchor('chat')), 0, DWELL_MS + 100)
    expect(text).toContain('Are we still on for Thursday?')
    expect(text).toContain('Claude is thinking')
  })

  it('stays open through a small head movement (a nod)', () => {
    const h = setup()
    h.add(item('chat'))
    const t = open(h, 'chat')
    const a = h.anchor('chat')
    run(h, lookAt([a[0], a[1] - 8, 0]), t, t + RELEASE_MS + 300)
    expect(h.open?.id).toBe('chat')
  })

  it('swipe moves the diamond, tap sends, and the source is told', () => {
    const feed = new MockFeed()
    const report = vi.spyOn(feed, 'report')
    const h = new Halo(offline, feed)
    h.layout(screen, 10)
    h.add(item('chat'))
    const t = open(h, 'chat')
    h.move(1)
    expect(composeFrame(h.card())).toContain(`${GLYPH.diamond} 5 pm is better`)
    h.move(-1); h.move(-1)
    expect(composeFrame(h.card())).toContain(`${GLYPH.diamond} dismiss`)
    h.move(1); h.move(1)
    expect(h.tap(t)).toBe(true)
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ id: 'chat-1' }), { do: 'send', text: '5 pm is better' }, t)
    const text = run(h, lookAt(h.anchor('chat')), t, t + 100)
    expect(text).toContain('Nothing waiting.')
    expect(text).toContain('sent to Philippe')
  })

  it('asks Claude for a brief when an item arrives, and uses its answer', async () => {
    const calls: AssistRequest[] = []
    const h = setup(async r => {
      calls.push(r)
      return { summary: 'Philippe needs a time for Thursday.', say: '', drafts: ['3 pm is good', 'Make it 5'] }
    })
    h.add(item('chat'))
    await flush()
    expect(calls[0]).toMatchObject({ kind: 'brief', slot: 'chats', from: 'Philippe', history: [] })
    const text = run(h, lookAt(h.anchor('chat')), 0, DWELL_MS + 100)
    expect(text).toContain('Philippe needs a time for Thursday.')
    expect(text).toContain(`${GLYPH.diamond} 3 pm is good`)
    expect(h.current()?.brief.by).toBe('claude')
  })

  it('hold to talk: keeps the card open, and what you said becomes the first draft', async () => {
    const calls: AssistRequest[] = []
    const h = setup(async r => {
      calls.push(r)
      return r.kind === 'talk'
        ? { summary: 'You want 5 pm.', say: 'I will tell her 5 pm works.', drafts: ['5 pm works for me, see you then', 'Yes, 3 pm works'] }
        : { summary: 'Philippe asks about Thursday.', say: '', drafts: ['Yes, 3 pm works'] }
    })
    h.add(item('chat'))
    await flush()
    const t = open(h, 'chat')
    expect(h.canTalk).toBe(true)
    expect(h.talkStart(t)).toBe(true)
    // Looking away while talking does not close the card.
    const listening = run(h, laptop(), t, t + RELEASE_MS + 300)
    expect(h.open?.id).toBe('chat')
    expect(listening).toContain('listening')
    expect(h.talkEnd()).toBe(true)
    await h.speech('tell her 5 works', t + 2000)
    expect(calls.at(-1)).toMatchObject({ kind: 'talk', utterance: 'tell her 5 works' })
    const text = composeFrame(h.card())
    expect(text).toContain('Claude: I will tell her 5 pm works.')
    expect(text).toContain(`${GLYPH.diamond} 5 pm works for me, see you then`)
  })

  it('offline, your words become the first draft as they are', async () => {
    const h = setup()
    h.add(item('chat'))
    const t = open(h, 'chat')
    h.talkStart(t); h.talkEnd()
    await h.speech('Make it 5 pm', t + 1000)
    expect(composeFrame(h.card())).toContain(`${GLYPH.diamond} Make it 5 pm`)
    expect(composeFrame(h.card())).toContain('you: Make it 5 pm')
  })

  it('typed or late speech lands on the card you looked at last', async () => {
    const h = setup()
    h.add(item('chat'))
    const t = open(h, 'chat')
    run(h, laptop(), t, t + RELEASE_MS + 300)
    expect(h.open).toBeNull()
    await h.speech('Make it Friday', t + 2000)
    const again = run(h, lookAt(h.anchor('chat')), t + 3000, t + 3000 + DWELL_MS + 100)
    expect(again).toContain(`${GLYPH.diamond} Make it Friday`)
  })

  it('says voice is off and keeps the card when there is no speech service', () => {
    const h = setup()
    h.add(item('chat'))
    const t = open(h, 'chat')
    h.voiceOff(t)
    const text = composeFrame(h.card())
    expect(text).toContain('voice off')
    expect(text).toContain('nod, swipe or tap')
    expect(h.isTalking).toBe(false)
  })

  it('says so when nothing was heard', async () => {
    const h = setup()
    h.add(item('chat'))
    const t = open(h, 'chat')
    h.talkStart(t); h.talkEnd()
    await h.speech('', t + 500)
    expect(composeFrame(h.card())).toContain("didn't catch that")
  })
})

describe('halo queue card', () => {
  const ev = (n: number): HaloItem => ({ id: `e${n}`, slot: 'events', from: 'Conference Confetti', text: `Event ${n} in Amsterdam.`, meta: `Jun ${n} · match 9${n}%`, at: 0 })

  it('shows one suggestion with keep and skip; nod keeps, shake skips', () => {
    const feed = new MockFeed()
    const report = vi.spyOn(feed, 'report')
    const h = new Halo(offline, feed)
    h.layout(screen, 10)
    h.add(ev(1)); h.add(ev(2))
    const t = open(h, 'events')
    const text = composeFrame(h.card())
    expect(text).toContain('events · Conference Confetti  1/2')
    expect(text).toContain('Event 1 in Amsterdam.')
    expect(text).toContain('match 91%')
    expect(text).toContain(`${GLYPH.diamond} keep`)
    expect(text).toContain(`${GLYPH.bullet} skip`)
    expect(h.gesture('nod', t)).toBe(true)
    expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'e1' }), { do: 'approve' }, t)
    expect(composeFrame(h.card())).toContain('Event 2 in Amsterdam.')
    expect(h.gesture('shake', t + 10)).toBe(true)
    expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'e2' }), { do: 'skip' }, t + 10)
    expect(composeFrame(h.card())).toContain('Nothing waiting.')
  })

  it('ignores a gesture right after the card opens', () => {
    const h = setup()
    h.add(ev(1))
    run(h, lookAt(h.anchor('events')), 0, DWELL_MS + 50)
    expect(h.open?.id).toBe('events')
    expect(h.gesture('nod', DWELL_MS + 60)).toBe(false)
    expect(h.gesture('nod', DWELL_MS + 60 + GESTURE_AFTER_MS)).toBe(true)
  })

  it('can be talked to (keep / skip by voice; see "halo voice on a queue card")', () => {
    const h = setup()
    h.add(ev(1))
    const t = open(h, 'events')
    expect(h.canTalk).toBe(true)
    expect(h.talkStart(t)).toBe(true)
  })
})

describe('halo away list', () => {
  it('lists what waits when there is no face', () => {
    const h = setup()
    h.add(item('chat'))
    h.add({ id: 'r', slot: 'repo', from: 'spatialG2 agent', text: 'Open a PR?', at: 0 })
    const text = composeFrame(h.frame(null, hud, 0))
    expect(text).toContain('roam · 2 waiting')
    expect(text).toContain(`${GLYPH.diamond} chats (1)  Philippe:`)
    expect(text).toContain(`${GLYPH.dot} repos (1)  spatialG2 agent: Open a PR?`)
    expect(text).toContain(`${GLYPH.mid} spark  nothing waiting`)
  })
})

describe('halo hand-off between the away list and the icons', () => {
  /** The item drawn for `label` in a frame (the row's "· proxie" or the arrow "proxie >"). */
  const find = (items: { x: number; y: number; text: string }[], label: string) =>
    items.find(i => new RegExp(`(^|\\s)${label}(\\s|$)`).test(i.text))

  /** Away list until t = 500, then the face is found: the frames from 550 on, every 25 ms. */
  function sitDown(h: Halo) {
    for (let t = 0; t <= 500; t += 50) h.frame(null, hud, t)
    const frames: { t: number; items: ReturnType<Halo['frame']> }[] = []
    for (let t = 550; t <= 550 + HANDOFF_MS + 100; t += 25) frames.push({ t, items: h.frame(laptop(), hud, t) })
    return frames
  }

  it('flies each row to its icon in a few eased steps when the face is found', () => {
    const h = setup()
    h.add(item('chat'))
    h.add(item('web', { id: 'w', from: 'Visitor' }))
    const frames = sitDown(h)
    const during = frames.filter(f => f.t - 550 < HANDOFF_MS)
    // No away-list header or card while flying: only the five slots.
    for (const f of during) {
      expect(composeFrame(f.items)).not.toContain('roam')
      expect(f.items).toHaveLength(SLOTS.length)
    }
    // Stepped, so each glasses push shows a new position: about HANDOFF_MS / HANDOFF_STEP_MS of them.
    const distinct = new Set(during.map(f => composeFrame(f.items)))
    expect(distinct.size).toBe(Math.round(HANDOFF_MS / HANDOFF_STEP_MS))
    // The proxie row (left, row 3) slides right toward its icon; spark goes up.
    const site = during.map(f => find(f.items, 'proxie')!.x)
    for (let i = 1; i < site.length; i++) expect(site[i]).toBeGreaterThanOrEqual(site[i - 1])
    expect(site.at(-1)!).toBeGreaterThan(site[0] + 200)
    const spark = during.map(f => find(f.items, 'spark')!.y)
    expect(spark.at(-1)!).toBeLessThan(spark[0])
    // Afterwards, exactly the frame the instant switch would draw.
    const instant = setup()
    instant.handoffMs = 0
    instant.add(item('chat'))
    instant.add(item('web', { id: 'w', from: 'Visitor' }))
    const ref = sitDown(instant)
    expect(composeFrame(frames.at(-1)!.items)).toBe(composeFrame(ref.at(-1)!.items))
  })

  it('switches at once with handoffMs 0 (the old behaviour)', () => {
    const h = setup()
    h.handoffMs = 0
    h.add(item('web', { id: 'w', from: 'Visitor' }))
    const first = sitDown(h)[0]
    const text = composeFrame(first.items)
    expect(text).toContain('proxie >')
    expect(text).not.toContain('roam')
  })

  it('flies back into the stack when the face is lost, then shows the away list', () => {
    const h = setup()
    h.add(item('chat'))
    let t = 0
    for (; t <= 2000; t += 50) h.frame(laptop(), hud, t)
    const lost = t
    const first = h.frame(null, hud, lost)
    expect(composeFrame(first)).not.toContain('roam')
    expect(first).toHaveLength(SLOTS.length)
    let text = ''
    for (t = lost; t <= lost + HANDOFF_MS + 50; t += 25) text = composeFrame(h.frame(null, hud, t))
    expect(text).toContain('roam · 1 waiting')
  })

  it('turns round from where the rows are when the face comes and goes mid-flight', () => {
    // Mid-flight: lose the face. The next frame starts from the drawn positions, not from the icons.
    const h2 = setup()
    for (let t = 0; t <= 500; t += 50) h2.frame(null, hud, t)
    let mid: ReturnType<Halo['frame']> = []
    for (let t = 550; t <= 550 + HANDOFF_MS / 2; t += 25) mid = h2.frame(laptop(), hud, t)
    const back = h2.frame(null, hud, 550 + HANDOFF_MS / 2 + 25)
    const midSite = find(mid, 'proxie')!, backSite = find(back, 'proxie')!
    expect(Math.abs(backSite.x - midSite.x)).toBeLessThan(30)
  })

  it('eases slow at both ends', () => {
    expect(easeInOut(0)).toBe(0)
    expect(easeInOut(1)).toBe(1)
    expect(easeInOut(0.5)).toBeCloseTo(0.5, 5)
    expect(easeInOut(0.1)).toBeLessThan(0.1)
    expect(easeInOut(0.9)).toBeGreaterThan(0.9)
  })
})

describe('halo cards fit the display', () => {
  it('composes every scripted item without dropping a line', () => {
    const h = setup()
    for (const s of [...SCRIPT, ...FILM_SCRIPT]) h.add({ ...s, id: s.slot + s.afterMs + s.from, at: 0 })
    for (const def of SLOTS) {
      const t = open(h, def.id, 10_000 * (SLOTS.indexOf(def) + 1))
      const items = h.card()
      expect(Halo.fits(items)).toBe(true)
      const text = composeFrame(items)
      // Every item made it onto a row (composeFrame drops overlapping ones silently).
      const rows = new Set(items.map(i => Math.floor(i.y / 27)))
      expect(text.split('\n').filter(Boolean).length).toBeGreaterThanOrEqual(rows.size)
      run(h, laptop(), t, t + RELEASE_MS + 300)
    }
  })
})

describe('mock feed', () => {
  it('plays the script on the clock, skips ahead, and queues follow-ups', () => {
    const f = new MockFeed()
    f.restart(1000)
    expect(f.due(1000 + 3000)).toEqual([])
    const first = f.due(1000 + SCRIPT[0].afterMs)
    expect(first.map(i => i.slot)).toEqual([SCRIPT[0].slot])
    const next = f.skip(5000)!
    expect(next.slot).toBe(SCRIPT[1].slot)
    expect(f.remaining).toBe(SCRIPT.length - 2)
    f.report(first[0], { do: 'send', text: 'Yes, 3 pm works' }, 6000)
    expect(f.due(6000 + 14_000).some(i => i.from === 'Philippe' && /glasses/.test(i.text))).toBe(false)
    expect(f.due(6000 + 15_000).some(i => i.from === 'Philippe' && /glasses/.test(i.text))).toBe(true)
  })

  it('plays the demo-video timeline with no follow-ups and nothing in the repo slot', () => {
    const f = new MockFeed()
    f.use('film')
    f.restart(0)
    expect(f.due(7999)).toEqual([])
    expect(f.due(8000).map(i => i.from)).toEqual(['Philippe'])
    expect(f.due(41_200).map(i => i.slot)).toEqual(['events', 'events', 'events'])
    f.report({ id: 'm1', slot: 'chat', from: 'Philippe', text: 'x', at: 0 }, { do: 'send', text: 'Yes, 3 pm works' }, 9000)
    const rest = f.due(300_000)
    expect(rest.map(i => i.slot)).toEqual(['web', 'chat', 'spark', 'spark', 'chat'])
    expect(rest.find(i => i.urgent)?.text).toMatch(/^Disk 96% full/)
    expect(rest.at(-1)!.text).toContain('second pair of glasses')
    expect(FILM_SCRIPT.some(s => s.slot === 'repo')).toBe(false)
    f.use('nope')
    expect(f.script).toBe(SCRIPTS[0])
  })

  it('with Telegram on the chat slot (HALO_LIVE_SLOTS=repo,chat) the film still plays everything else', () => {
    const f = new MockFeed()
    f.use('film')
    f.live.add('repo')
    f.live.add('chat')
    f.restart(0)
    expect(f.due(300_000).map(i => i.slot)).toEqual(['events', 'events', 'events', 'web', 'spark', 'spark'])
    expect(FILM_SCRIPT.filter(s => s.slot === 'events').map(s => s.text.split('.')[0]))
      .toEqual(['Factory Innovation Week Tokyo 2027, Wearable Expo', 'AI EXPO KOREA 2027', 'FOSDEM 2027'])
  })

  it('follows up on the repo agent only when you asked for the PR', () => {
    const repo = { id: 'r', slot: 'repo', from: 'agent', text: 'PR?', at: 0 }
    expect(followUp(repo, { do: 'send', text: 'Open the PR' })).not.toBeNull()
    expect(followUp(repo, { do: 'send', text: 'Finish the away list first' })).toBeNull()
    expect(followUp(repo, { do: 'skip' })).toBeNull()
  })

  it("asks Philippe's follow-up once: not after answering it, and never for a live chat", () => {
    const send = { do: 'send', text: 'Yes please' } as const
    const maya = { id: 'm', slot: 'chat', from: 'Philippe', text: 'Are we still on for Thursday?', at: 0 }
    const second = followUp(maya, send)!
    expect(second.text).toContain('second pair of glasses')
    // Answering the follow-up asks nothing more (it came back on Nov 26).
    expect(followUp({ ...second, id: 'm2', at: 0 }, send)).toBeNull()
    // A real Telegram chat in the same slot gets no scripted Philippe reply.
    expect(followUp({ id: 't', slot: 'chat', from: 'Jeff', text: 'Hi!', at: 0 }, send)).toBeNull()
    const f = new MockFeed()
    f.script = { id: 't', label: 't', items: [], followUps: true } // only follow-ups can appear
    f.restart(0)
    f.report({ id: 't', slot: 'chat', from: 'Philippe', text: 'Are we still on?', at: 0, live: 'telegram' }, send, 1000)
    expect(f.due(60_000)).toEqual([])
    f.report(maya, send, 1000) // the scripted Philippe still gets hers
    expect(f.due(60_000).map(i => i.text)).toEqual([second.text])
  })
})

describe('head gestures', () => {
  /** Feed a path of [ms, yaw, pitch] samples every 33 ms; returns the first gesture. */
  const feed = (g: HeadGestures, path: (t: number) => [number, number], ms: number, t0 = 0) => {
    for (let t = 0; t <= ms; t += 33) {
      const [yaw, pitch] = path(t)
      const r = g.push(t0 + t, yaw, pitch)
      if (r) return r
    }
    return null
  }
  const bump = (t: number, ms: number, amp: number) => amp * Math.sin((Math.PI * Math.min(t, ms)) / ms)

  it('sees a nod: pitch down and back, yaw still', () => {
    expect(feed(new HeadGestures(), t => [0.5, -bump(t, 500, 12)], 600)).toBe('nod')
  })

  it('a head shake is not a gesture any more (no is a finger swipe now)', () => {
    expect(feed(new HeadGestures(), t => [10 * Math.sin((2 * Math.PI * Math.min(t, 600)) / 600), 0.5], 700)).toBeNull()
  })

  it('does not take a slow look down at the keyboard for a nod', () => {
    expect(feed(new HeadGestures(), t => [0, -Math.min(15, t / 40)], 1500)).toBeNull()
  })

  it('does not take a head turn toward an icon for a gesture', () => {
    expect(feed(new HeadGestures(), t => [Math.min(25, t / 20), 0], 1200)).toBeNull()
  })

  it('counts a small nod from the raw pose (the filtered one is flattened)', () => {
    const g = new HeadGestures()
    let got = null
    for (let t = 0; t <= 1500 && !got; t += 33) {
      const raw = -bump(Math.max(0, t - 300), 420, 4.5)
      got = g.push(t, 0, raw * 0.3, { yaw: 0, pitch: raw })
    }
    expect(got).toBe('nod')
  })

  it('a held look down is not a nod', () => {
    expect(feed(new HeadGestures(), t => [0, -Math.min(15, t / 20)], 2500)).toBeNull()
  })

  it('waits out its cooldown after a gesture', () => {
    const g = new HeadGestures()
    expect(feed(g, t => [0, -bump(t, 500, 12)], 600)).toBe('nod')
    expect(feed(g, t => [0, -bump(t, 500, 12)], 600, 700)).toBeNull()
    expect(feed(g, t => [0, -bump(t, 500, 12)], 600, 2500)).toBe('nod')
  })
})

describe('halo live items', () => {
  const ask = (over: Partial<HaloItem> = {}): HaloItem => ({
    id: 'x1', slot: 'repo', from: 'Claude Code · app', text: 'Allow Bash: npm test?', at: 0, choices: ['Allow', 'Deny'], live: 'ask', ...over,
  })

  it('offers the asker\'s own answers instead of Claude\'s drafts, and reports the pick', async () => {
    const h = setup(async () => ({ summary: 'Wants to run the tests.', say: '', drafts: ['Sure, go ahead'] }))
    const got: unknown[] = []
    h.onResolve = (it, o) => got.push([it.id, it.live, o])
    h.add(ask())
    await flush()
    const t = open(h, 'repo')
    const text = composeFrame(h.card())
    expect(text).toContain(`${GLYPH.diamond} Allow`)
    expect(text).toContain('Deny')
    expect(text).not.toContain('Sure, go ahead')
    h.move(1)
    h.tap(t)
    expect(got).toEqual([['x1', 'ask', { do: 'send', text: 'Deny' }]])
  })

  it('what you say picks a choice, or goes back as your own words', async () => {
    const h = setup()
    h.add(ask())
    const t = open(h, 'repo')
    h.talkStart(t); h.talkEnd()
    await h.speech('yes, allow it', t + 500)
    expect(composeFrame(h.card())).toContain(`${GLYPH.diamond} Allow`)
    h.talkStart(t + 1000); h.talkEnd()
    await h.speech('no, run only the unit tests', t + 1500)
    expect(composeFrame(h.card())).toContain(`${GLYPH.diamond} no, run only the unit tests`)
  })

  it('passes the choices to Claude and takes its pick', async () => {
    const calls: AssistRequest[] = []
    const h = setup(async r => { calls.push(r); return { summary: 's', say: 'Allowing it.', drafts: r.kind === 'talk' ? ['allow'] : [] } })
    h.add(ask())
    await flush()
    const t = open(h, 'repo')
    h.talkStart(t); h.talkEnd()
    await h.speech('go for it', t + 500)
    expect(calls.at(-1)).toMatchObject({ kind: 'talk', choices: ['Allow', 'Deny'] })
    expect(composeFrame(h.card())).toContain(`${GLYPH.diamond} Allow`)
  })

  it('ignores a second copy of an item and takes one back when its source gives up', () => {
    const h = setup()
    h.add(ask()); h.add(ask())
    expect(h.describe().find(d => d.id === 'repo')?.pending).toBe(1)
    expect(h.remove('x1', 1000, 'timeout')).toBe(true)
    expect(h.describe().find(d => d.id === 'repo')?.pending).toBe(0)
    expect(h.remove('x1', 1000)).toBe(false)
  })

  it('matches spoken words to one choice only', () => {
    expect(matchChoice('Allow', ['Allow', 'Deny'])).toBe('Allow')
    expect(matchChoice('ok, deny that', ['Allow', 'Deny'])).toBe('Deny')
    expect(matchChoice('allow or deny?', ['Allow', 'Deny'])).toBeNull()
    expect(matchChoice('disallowed', ['Allow', 'Deny'])).toBeNull()
  })

  it('a mock feed stays quiet in slots a live source fills', () => {
    const f = new MockFeed()
    f.live = new Set(['events'])
    f.restart(0)
    const all = f.due(10_000_000)
    expect(all.length).toBeGreaterThan(0)
    expect(all.some(i => i.slot === 'events')).toBe(false)
  })

  it('a real agent never waits behind a scripted one', () => {
    const feed = new MockFeed()
    const h = new Halo(offline, feed)
    h.layout(screen, 10)
    h.add(item('repo', { id: 'mock-1' }))
    h.goLive('repo')
    h.add(ask())
    expect(h.describe().find(d => d.id === 'repo')?.top).toContain('Allow Bash: npm test?')
    expect(h.describe().find(d => d.id === 'repo')?.pending).toBe(1)
    expect(feed.live.has('repo')).toBe(true)
  })
})

describe('halo launch and links', () => {
  const all = Object.fromEntries(SLOTS.map(d => [d.id, { source: 'demo', state: 'connected' as const }]))

  it('shows the icon and a status line, then the room', () => {
    const h = setup()
    h.setLinks(all)
    h.splash(0)
    const text = composeFrame(h.frame(laptop(), hud, 0))
    expect(text).toContain('Halo')
    expect(text).toContain('5 slots ready · demo sources')
    expect(text).toContain(GLYPH.dash.repeat(8))
    const after = run(h, laptop(), 100, SPLASH_MS + 100)
    expect(after).not.toContain('slots ready')
  })

  it('says which slots are not linked, dims them, and lights one up when linked', () => {
    const h = setup()
    h.setLinks({ ...all, repo: null, chat: { source: 'telegram', state: 'connected' } })
    expect(h.statusLine()).toBe('4 slots ready · repos not linked')
    const near = lookAt(h.anchor('repo'))
    // Near the repo icon, not on it long enough to open: dimmed.
    expect(composeFrame(h.frame(near, hud, 0))).toContain(`${GLYPH.cross} repos`)
    h.link('repo', { source: 'claude-code', state: 'connected' }, 100)
    expect(composeFrame(h.frame(near, hud, 150))).toContain(`${GLYPH.star} repos linked`)
    expect(h.statusLine()).toBe('5 slots ready · chats, repos live')
    expect(run(h, laptop(), 200, 3500)).not.toContain('repos linked')
  })
})

describe('halo first-run setup', () => {
  it('aims at the screen, then walks through each icon, and opens no card on the way', () => {
    const h = setup()
    h.add(item('chat'))
    const onAim = vi.fn(() => true)
    const done = vi.fn()
    h.onAim = onAim
    h.onSetupDone = done
    h.startSetup()
    expect(run(h, laptop(), 0, 100)).toContain('Look at the middle of your laptop screen')
    h.tap(150)
    expect(onAim).toHaveBeenCalledOnce()
    expect(h.wantsNod).toBe(true)
    expect(run(h, laptop(), 160, 190)).toContain("Nod once, the way you'd say yes.")
    h.tap(195) // tap skips the nod
    expect(run(h, laptop(), 200, 300)).toContain('look left: chats (1/5)')
    // Find the chat icon: it moves on to proxie, and the chat card stays shut.
    const t = run(h, lookAt(h.anchor('chat')), 400, 400 + DWELL_MS + 100)
    expect(h.open).toBeNull()
    expect(t).not.toContain('Philippe asks')
    // After the "★ chat" toast (900 ms) the next prompt shows.
    expect(run(h, laptop(), 2300, 2400)).toContain('look right: proxie (2/5)')
    for (let i = 0; i < 4; i++) h.tap(2500 + i) // tap skips an icon
    expect(done).toHaveBeenCalledWith(false)
    expect(run(h, laptop(), 2600, 2700)).toContain('All set.')
    expect(h.inSetup).toBe(false)
  })

  it('asks for one nod after the aim, and goes on once the tracker has measured it', () => {
    const h = setup()
    h.startSetup()
    h.tap(0)
    expect(run(h, laptop(), 10, 60)).toContain('Halo setup 2/3')
    h.nodMeasured('got your nod', 100)
    expect(h.wantsNod).toBe(false)
    const text = run(h, laptop(), 150, 200)
    expect(text).toContain('got your nod')
    expect(text).toContain('Halo setup 3/3')
  })

  it('skips the nod step without webcam gestures', () => {
    const h = setup()
    h.nodStep = false
    h.startSetup()
    expect(run(h, laptop(), 0, 50)).toContain('Halo setup 1/2')
    h.tap(60)
    expect(h.wantsNod).toBe(false)
    expect(run(h, laptop(), 100, 150)).toContain('look left: chats (1/5)')
  })

  it('hold skips it', () => {
    const h = setup()
    const done = vi.fn()
    h.onSetupDone = done
    h.startSetup()
    h.skipSetup(0)
    expect(done).toHaveBeenCalledWith(true)
    expect(composeFrame(h.frame(laptop(), hud, 10))).toContain('Setup skipped.')
  })
})

describe('halo focus mode', () => {
  it('holds non-urgent items while he works, lets asks through, and lets go when he pauses', () => {
    const h = setup()
    h.focusMode = true
    h.activity(0)
    h.add(item('chat'))
    let text = run(h, laptop(), 0, 500)
    expect(text).not.toContain('< chat')
    expect(text).toContain('focus · 1 held')
    h.add({ id: 'r', slot: 'repo', from: 'Claude Code', text: 'Run npm test?', choices: ['Allow', 'Deny'], live: 'ask', at: 600 })
    text = run(h, laptop(), 600, 800)
    expect(text).toMatch(/repo/)
    expect(text).toContain('focus · 1 held')
    // Busy on the laptop: still held.
    h.activity(800)
    expect(run(h, laptop(), 850, 800 + PAUSE_MS - 100)).not.toContain('< chat')
    // Quiet for PAUSE_MS: out they come.
    text = run(h, laptop(), 800 + PAUSE_MS - 50, 800 + PAUSE_MS + 200)
    expect(text).toContain('< chat')
    expect(text).toContain('focus paused · 1 waiting')
  })

  it('does nothing with focus mode off', () => {
    const h = setup()
    h.activity(0)
    h.add(item('chat'))
    expect(run(h, laptop(), 0, 300)).toContain('< chat')
  })

  it('plays the script\'s busy stretches', () => {
    const f = new MockFeed()
    f.script = { id: 't', label: 't', items: [], followUps: false, focus: [{ fromMs: 1000, toMs: 2000 }] }
    expect(f.working(1500)).toBe(false) // not started
    f.restart(0)
    expect([f.working(500), f.working(1500), f.working(2500)]).toEqual([false, true, false])
  })

  it('in the film, Sam arrives while he is busy and the Spark alert is the urgent one', () => {
    const w = FILM_FOCUS[0]
    const inside = (ms: number) => ms >= w.fromMs && ms < w.toMs
    const sam = FILM_SCRIPT.find(s => s.from === 'Sam')!
    const alert = FILM_SCRIPT.find(s => s.urgent)!
    expect([inside(sam.afterMs), inside(alert.afterMs), alert.slot]).toEqual([true, true, 'spark'])
    expect(FILM_SCRIPT.filter(s => s.urgent)).toHaveLength(1)
    expect(scriptById('film').focus).toBe(FILM_FOCUS)
  })
})

describe('halo revise by voice', () => {
  it('rewrites the selected draft with Claude and sends nothing until a tap', async () => {
    const reqs: AssistRequest[] = []
    const assist: AssistFn = async r => {
      reqs.push(r)
      if (r.kind === 'revise') return { summary: '', say: '', drafts: ['5 pm?', '5 pm is better'] }
      return { summary: 'Philippe asks about Thursday.', say: '', drafts: ['Yes, 3 pm works', '5 pm is better'] }
    }
    const h = setup(assist)
    const sent = vi.fn()
    h.onResolve = sent
    h.add(item('chat'))
    await flush()
    const t = open(h, 'chat')
    h.move(1) // ◆ on "5 pm is better"
    await h.speech('shorter', t)
    const r = reqs.find(q => q.kind === 'revise')!
    expect(r.draft).toBe('5 pm is better')
    expect(r.utterance).toBe('shorter')
    const text = run(h, lookAt(h.anchor('chat')), t, t + 100)
    expect(text).toContain(`${GLYPH.diamond} 5 pm?`)
    expect(text).toContain('shorter: rewritten, nod to send')
    expect(sent).not.toHaveBeenCalled()
    h.tap(t + 200)
    expect(sent).toHaveBeenCalledWith(expect.anything(), { do: 'send', text: '5 pm?' })
  })

  it('rewrites offline too, and leaves fixed answers alone', async () => {
    const h = setup()
    h.add(item('chat'))
    await flush()
    const t = open(h, 'chat')
    await h.speech('make it warmer', t)
    expect(run(h, lookAt(h.anchor('chat')), t, t + 100)).toContain(`${GLYPH.diamond} Yes, 3 pm works, thanks so much!`)

    const reqs: AssistRequest[] = []
    const g = setup(async r => { reqs.push(r); return { offline: true } })
    g.add({ id: 'a', slot: 'repo', from: 'Claude Code', text: 'Run rm -rf build?', choices: ['Allow', 'Deny'], live: 'ask', at: 0 })
    const u = open(g, 'repo')
    await g.speech('shorter', u)
    expect(reqs.map(q => q.kind)).not.toContain('revise')
  })

  it('knows a style change from a reply', () => {
    expect(reviseStyle('shorter')).toBe('shorter')
    expect(reviseStyle('Make it a bit warmer.')).toBe('warmer')
    expect(reviseStyle('more formal please')).toBe('more formal')
    expect(reviseStyle('less formal')).toBe('more casual')
    expect(reviseStyle('tell her the meeting is shorter this week')).toBeNull()
    expect(reviseStyle('yes 3 pm')).toBeNull()
    expect(localRevise('Yes, and share my calendar link', 'shorter')).toBe('Share my calendar link')
    expect(localRevise('Can we move it to Friday?', 'shorter')).toBe('Can we move it')
    expect(localRevise("I can't do 5 pm", 'more formal')).toBe('I cannot do 5 pm. Thank you.')
    expect(localRevise('Thanks, looking now', 'warmer')).toBe('Thanks so much, looking now!')
    expect(localRevise('Yes please', 'warmer')).toBe('Yes please, thanks so much!')
  })
})

describe('halo ring-only', () => {
  it('swipes through every slot with no face, taps one open, acts, and goes back', () => {
    const h = setup()
    const sent = vi.fn()
    h.onResolve = sent
    h.add({ id: 'w', slot: 'web', from: 'JB Proxie', via: 'jeffxr.com', text: 'Visitor asks about retail AR.', at: 0, fallback: { summary: 'Retail AR question.', drafts: ['Send the bot draft'] } })
    expect(composeFrame(h.frame(null, hud, 0))).toContain(`${GLYPH.diamond} chats  nothing waiting`)
    expect(h.away).toBe(true)
    h.move(1)
    expect(composeFrame(h.frame(null, hud, 50))).toContain(`${GLYPH.diamond} proxie (1)`)
    h.tap(100)
    let text = run(h, null, 100, 200 + SEEN_MS)
    expect(h.open?.id).toBe('web')
    expect(text).toContain('JB Proxie · jeffxr.com')
    expect(text).toContain(`${GLYPH.bullet} back`)
    h.tap(900) // the ◆ is on the first draft
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ id: 'w' }), { do: 'send', text: 'Send the bot draft' })
    text = run(h, null, 950, 1000)
    expect(text).toContain('Nothing waiting.')
    h.tap(1050) // back
    text = run(h, null, 1100, 1150)
    expect(h.open).toBeNull()
    expect(text).toContain(`${GLYPH.diamond} proxie  nothing waiting`)
  })

  it('swipes skip empty slots, and step through all of them when every slot is empty', () => {
    const h = setup()
    h.add({ id: 'w', slot: 'web', from: 'JB Proxie', via: 'jeffxr.com', text: 'Visitor asks about retail AR.', at: 0 })
    h.add({ id: 'e', slot: 'events', from: 'Conference Confetti', text: 'FOSDEM 2027', at: 0 })
    const at = (t: number) => composeFrame(h.frame(null, hud, t))
    h.move(1)
    expect(at(10)).toContain(`${GLYPH.diamond} proxie (1)`)
    h.move(1) // past repo and spark
    expect(at(20)).toContain(`${GLYPH.diamond} events (1)`)
    h.move(1) // wraps past chat
    expect(at(30)).toContain(`${GLYPH.diamond} proxie (1)`)
    h.move(-1) // backwards, wrapping
    expect(at(40)).toContain(`${GLYPH.diamond} events (1)`)
    const empty = setup()
    empty.move(1)
    expect(composeFrame(empty.frame(null, hud, 0))).toContain(`${GLYPH.diamond} proxie  nothing waiting`)
  })
})


describe('halo glasses-only gestures (IMU)', () => {
  /** Ring-only: pin the chat card from the away list and let it settle. */
  function pinnedChat() {
    const h = setup()
    const sent = vi.fn()
    h.onResolve = sent
    h.imuGestures = true
    h.add(item('chat'))
    h.tap(0) // the ◆ starts on chat
    run(h, null, 0, GESTURE_AFTER_MS + 100)
    return { h, sent, t: GESTURE_AFTER_MS + 100 }
  }

  it('says the gestures on a pinned card', () => {
    const { h, t } = pinnedChat()
    expect(run(h, null, t, t + 50)).toContain('nod down send · chin up dismiss · tap')
  })

  it('nod down sends only after "sending...", and a tap in time cancels it', () => {
    const { h, sent, t } = pinnedChat()
    expect(h.imuGesture('down', t)).toBe(true)
    let text = run(h, null, t, t + 100)
    expect(text).toContain('sending to Philippe... tap to cancel')
    expect(text).toContain('Nothing waiting.')
    expect(sent).not.toHaveBeenCalled()
    h.tap(t + 200)
    text = run(h, null, t + 250, t + 300)
    expect(text).toContain('cancelled, nothing sent')
    expect(text).toContain('chats · Philippe')
    run(h, null, t + 300, t + SEND_GRACE_MS + 500)
    expect(sent).not.toHaveBeenCalled()

    const t2 = t + SEND_GRACE_MS + 600
    run(h, null, t2 - 100, t2) // card open again long enough
    h.imuGesture('down', t2)
    run(h, null, t2, t2 + SEND_GRACE_MS + 100)
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ from: 'Philippe' }), expect.objectContaining({ do: 'send' }))
  })

  it('chin up dismisses with "tap to undo", and passes nothing on until the undo line runs out', () => {
    const { h, sent, t } = pinnedChat()
    h.imuGesture('up', t)
    expect(run(h, null, t, t + 100)).toContain('dismissed · tap to undo')
    run(h, null, t + 100, t + UNDO_MS - 100)
    expect(sent).not.toHaveBeenCalled()
    run(h, null, t + UNDO_MS - 100, t + UNDO_MS + 100)
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ from: 'Philippe' }), { do: 'skip' })
  })

  it('undo puts the item back on top of its card', () => {
    const { h, sent, t } = pinnedChat()
    h.imuGesture('up', t)
    h.tap(t + 500)
    const text = run(h, null, t + 550, t + 600)
    expect(text).toContain('undone')
    expect(text).toContain('chats · Philippe')
    run(h, null, t + 600, t + UNDO_MS + 500)
    expect(sent).not.toHaveBeenCalled()
  })

  it('ignores a gesture right after the card opens, and with nothing on it', () => {
    const h = setup()
    h.add(item('chat'))
    h.tap(0)
    run(h, null, 0, 100)
    expect(h.imuGesture('down', 100)).toBe(false)
    const e = setup()
    e.move(1); e.tap(0) // proxie: nothing waiting
    run(e, null, 0, GESTURE_AFTER_MS + 100)
    expect(e.imuGesture('down', GESTURE_AFTER_MS + 100)).toBe(false)
  })

  it('on a queue card, down keeps and up skips', () => {
    const h = setup()
    const sent = vi.fn()
    h.onResolve = sent
    h.add({ id: 'e1', slot: 'events', from: 'Conference Confetti', text: 'FOSDEM 2027', at: 0 })
    h.move(1); h.tap(0) // swipes skip empty slots, so one swipe reaches events
    run(h, null, 0, GESTURE_AFTER_MS + 100)
    const t = GESTURE_AFTER_MS + 100
    h.imuGesture('down', t)
    expect(run(h, null, t, t + 50)).toContain('keeping... tap to cancel')
    run(h, null, t + 50, t + SEND_GRACE_MS + 100)
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1' }), { do: 'approve' })
  })
})

describe('halo webcam hand gestures', () => {
  function openChat() {
    const h = setup()
    const sent = vi.fn()
    h.onResolve = sent
    h.add(item('chat'))
    h.tap(0)
    run(h, null, 0, GESTURE_AFTER_MS + 100)
    return { h, sent, t: GESTURE_AFTER_MS + 100 }
  }

  it('thumbs-up sends after "sending... swipe to cancel", and a swipe in time cancels it', () => {
    const { h, sent, t } = openChat()
    expect(h.handGesture('thumb', t)).toBe(true)
    expect(run(h, null, t, t + 100)).toContain('sending to Philippe... swipe to cancel')
    expect(h.waiting).toBe(true)
    expect(h.handGesture('swipe', t + 300)).toBe(true)
    expect(run(h, null, t + 350, t + 400)).toContain('cancelled, nothing sent')
    run(h, null, t + 400, t + SEND_GRACE_MS + 500)
    expect(sent).not.toHaveBeenCalled()

    const t2 = t + SEND_GRACE_MS + 600
    run(h, null, t2 - 100, t2)
    h.handGesture('thumb', t2)
    run(h, null, t2, t2 + SEND_GRACE_MS + 100)
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ from: 'Philippe' }), expect.objectContaining({ do: 'send' }))
  })

  it('a swipe dismisses with "tap to undo"', () => {
    const { h, sent, t } = openChat()
    expect(h.handGesture('swipe', t)).toBe(true)
    expect(run(h, null, t, t + 100)).toContain('dismissed · tap to undo')
    run(h, null, t + 100, t + UNDO_MS + 100)
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ from: 'Philippe' }), { do: 'skip' })
  })

  it('nothing happens right after the card opens', () => {
    const h = setup()
    h.add(item('chat'))
    h.tap(0)
    run(h, null, 0, 100)
    expect(h.handGesture('thumb', 100)).toBe(false)
  })
})

describe('halo voice on a queue card', () => {
  function eventsCard() {
    const h = setup()
    const sent = vi.fn()
    const assist = vi.fn(offline)
    const v = new Halo(assist, null)
    v.layout(screen, 10)
    for (const x of [h, v]) {
      x.onResolve = sent
      x.add({ id: 'e1', slot: 'events', from: 'Conference Confetti', text: 'FOSDEM 2027', at: 0 })
      x.add({ id: 'e2', slot: 'events', from: 'Conference Confetti', text: 'AI EXPO KOREA 2027', at: 0 })
    }
    const t = open(v, 'events')
    return { h: v, sent, assist, t }
  }

  it('hears "keep" / "skip" (Whisper punctuation and synonyms too), and nothing else', () => {
    expect(queueWord('Keep.')).toBe('approve')
    expect(queueWord('yes, add it')).toBe('approve')
    expect(queueWord('Skip!')).toBe('skip')
    expect(queueWord('nope, pass')).toBe('skip')
    expect(queueWord('keep or skip')).toBeNull()
    expect(queueWord('what is this event about anyway')).toBeNull()
    expect(queueWord('')).toBeNull()
  })

  it('does not read a negated answer as its opposite ("don\'t skip it" is not a skip)', () => {
    expect(queueWord("Don't skip it.")).toBeNull()
    expect(queueWord('Don\u2019t skip it.')).toBeNull()
    expect(queueWord('do not keep')).toBeNull()
    expect(queueWord("Don't.")).toBe('skip')
    expect(queueWord('Don\u2019t.')).toBe('skip')
    expect(queueWord('No, skip it.')).toBe('skip')
  })

  it('holds open the mic, says "listening", and a spoken keep waits behind "keeping... tap to cancel"', async () => {
    const { h, sent, assist, t } = eventsCard()
    expect(h.canTalk).toBe(true)
    expect(h.talkStart(t)).toBe(true)
    expect(run(h, lookAt(h.anchor('events')), t, t + 50)).toContain('listening... say keep or skip')
    h.talkEnd()
    expect(run(h, lookAt(h.anchor('events')), t + 100, t + 150)).toContain('hearing you...')
    await h.speech('Keep.', t + 200)
    const text = run(h, lookAt(h.anchor('events')), t + 200, t + 250)
    expect(text).toContain('keeping... tap to cancel')
    expect(text).toContain('AI EXPO KOREA') // the next pick is up
    expect(sent).not.toHaveBeenCalled()
    run(h, lookAt(h.anchor('events')), t + 250, t + 200 + SEND_GRACE_MS + 100)
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1' }), { do: 'approve' })
    expect(assist).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'talk' }))
  })

  it('a spoken skip can be undone, and an unclear word asks again without deciding', async () => {
    const { h, sent, t } = eventsCard()
    h.talkStart(t); h.talkEnd()
    await h.speech('what was that', t + 100)
    expect(run(h, lookAt(h.anchor('events')), t + 100, t + 150)).toContain('say keep or skip')
    expect(sent).not.toHaveBeenCalled()
    h.talkStart(t + 200); h.talkEnd()
    await h.speech('Skip.', t + 300)
    expect(run(h, lookAt(h.anchor('events')), t + 300, t + 350)).toContain('skipped · tap to undo')
    h.tap(t + 400)
    expect(run(h, lookAt(h.anchor('events')), t + 450, t + 500)).toContain('FOSDEM')
    run(h, lookAt(h.anchor('events')), t + 500, t + 300 + UNDO_MS + 200)
    expect(sent).not.toHaveBeenCalled()
  })
})

describe('numbered replies', () => {
  it('reads a spoken pick, with the usual ways of saying a number', () => {
    for (const said of ['3', 'Three.', 'number three', 'Number 3', 'the third one', '#3', 'option 3', 'pick three', 'go with the third', 'tree', 'number tree', '3rd'])
      expect(pickNumber(said), said).toEqual({ n: 3, style: null })
    expect(pickNumber('Two!')).toEqual({ n: 2, style: null })
    expect(pickNumber('the first one please')).toEqual({ n: 1, style: null })
  })

  it('takes "to", "too" and "for" as numbers only alone or after "number"', () => {
    expect(pickNumber('to')).toEqual({ n: 2, style: null })
    expect(pickNumber('Too.')).toEqual({ n: 2, style: null })
    expect(pickNumber('number to')).toEqual({ n: 2, style: null })
    expect(pickNumber('for')).toEqual({ n: 4, style: null })
    expect(pickNumber('to the office')).toBeNull()
    expect(pickNumber('for sure')).toBeNull()
    expect(pickNumber('too late')).toBeNull()
  })

  it('a number with a style word picks that reply and rewrites it', () => {
    expect(pickNumber('3, shorter')).toEqual({ n: 3, style: 'shorter' })
    expect(pickNumber('two warmer')).toEqual({ n: 2, style: 'warmer' })
    expect(pickNumber('number one but more formal')).toEqual({ n: 1, style: 'more formal' })
    expect(pickNumber('the second one, make it a bit shorter')).toEqual({ n: 2, style: 'shorter' })
  })

  it('a reply that starts with a number is still a reply', () => {
    for (const said of ['3 pm works for me', 'one more thing', 'two of us are coming', 'third time lucky', 'tell her 3', '13', 'shorter', ''])
      expect(pickNumber(said), said).toBeNull()
  })

  it('numbers the replies on a chat card, not dismiss, and not keep / skip', () => {
    const h = setup()
    h.add(item('chat'))
    open(h, 'chat')
    const text = composeFrame(h.card())
    expect(text).toContain(`1 ${GLYPH.diamond} Yes, 3 pm works`)
    expect(text).toContain(`2 ${GLYPH.bullet} 5 pm is better`)
    expect(text).not.toMatch(/\d [•◆] dismiss/)
    const q = setup()
    q.add(item('events', { text: 'FOSDEM 2027, Brussels' }))
    open(q, 'events')
    expect(composeFrame(q.card())).not.toMatch(/\d [•◆] (keep|skip)/)
  })

  it('numbers three at most; the rest come after by swiping', () => {
    const h = setup()
    h.add(item('chat', { fallback: { summary: 's', drafts: ['a one', 'b two', 'c three', 'd four'] } }))
    open(h, 'chat')
    h.move(1); h.move(1); h.move(1)
    const text = composeFrame(h.card())
    expect(text).toContain(`${GLYPH.diamond} d four`)
    expect(text).not.toMatch(/4 [•◆] d four/)
  })

  it('saying a number moves the diamond and sends nothing until a tap', async () => {
    const feed = new MockFeed()
    const report = vi.spyOn(feed, 'report')
    const calls: AssistRequest[] = []
    const h = new Halo(async r => { calls.push(r); return { offline: true } }, feed)
    h.layout(screen, 10)
    h.add(item('chat'))
    await flush()
    const t = open(h, 'chat')
    h.talkStart(t); h.talkEnd()
    await h.speech('number two', t + 500)
    expect(calls.filter(c => c.kind === 'talk')).toHaveLength(0)
    expect(report).not.toHaveBeenCalled()
    const text = composeFrame(h.card())
    expect(text).toContain(`2 ${GLYPH.diamond} 5 pm is better`)
    expect(text).toContain('2 selected')
    h.tap(t + 600)
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ id: 'chat-1' }), { do: 'send', text: '5 pm is better' }, t + 600)
  })

  it('a number past the list says how many there are', async () => {
    const h = setup()
    h.add(item('chat'))
    const t = open(h, 'chat')
    h.talkStart(t); h.talkEnd()
    await h.speech('three', t + 500)
    expect(composeFrame(h.card())).toContain('only 2 replies')
    expect(composeFrame(h.card())).toContain(`1 ${GLYPH.diamond} Yes, 3 pm works`)
  })

  it('"2, shorter" rewrites the second reply and puts it first, still unsent', async () => {
    const calls: AssistRequest[] = []
    const h = setup(async r => { calls.push(r); return { offline: true } })
    h.add(item('chat', { fallback: { summary: 's', drafts: ['Yes, 3 pm works', 'Sorry, 5 pm is better for me, if that works for you'] } }))
    await flush()
    const t = open(h, 'chat')
    h.talkStart(t); h.talkEnd()
    await h.speech('2, shorter', t + 500)
    expect(calls.at(-1)).toMatchObject({ kind: 'revise', draft: 'Sorry, 5 pm is better for me, if that works for you' })
    expect(h.options()[0].outcome).toMatchObject({ do: 'send' })
    expect(h.options()[0].label).not.toBe('Yes, 3 pm works')
    expect(h.current()?.item.id).toBe('chat-1')
  })

  it('keep and skip still decide an events card', async () => {
    const h = setup()
    h.add(item('events', { text: 'FOSDEM 2027, Brussels' }))
    const t = open(h, 'events')
    h.talkStart(t); h.talkEnd()
    await h.speech('keep', t + 500)
    expect(composeFrame(h.card())).toContain('keeping')
  })
})

describe('halo arrange', () => {
  it('grabs the icon in the box, drags it with the head, drops it, and keeps it there', () => {
    const h = setup()
    h.add(item('chat'))
    const moved: [string, number[]][] = []
    h.onArranged = (id, at) => moved.push([id, at])
    h.startArrange(0)
    const home = h.anchor('chat')
    // Looking at chat: it is caught, and no card opens however long he looks.
    const text = run(h, lookAt(home), 0, DWELL_MS * 2)
    expect(text).toContain('hold to move chat')
    expect(h.open).toBeNull()
    expect(h.dragStart(DWELL_MS * 2)).toBe(true)
    expect(h.dragging).toBe(true)
    // Turn to a spot 5 cm right and 4 cm up: the icon follows the sight line there.
    const target: Vec3 = [home[0] + 5, home[1] + 4, 0]
    // The whole hint fits on its row: what is held, how to drop it, how to cancel.
    expect(run(h, lookAt(target), DWELL_MS * 2 + 50, DWELL_MS * 2 + 300)).toContain('moving chats · let go to drop, swipe to cancel')
    expect(h.dragEnd()).toBe('chat')
    expect(moved).toHaveLength(1)
    expect(moved[0][1][0]).toBeCloseTo(target[0], 1)
    expect(moved[0][1][1]).toBeCloseTo(target[1], 1)
    // A new layout (every frame in the tracker) keeps it; reset puts it back.
    h.layout(screen, 10)
    expect(h.anchor('chat')[0]).toBeCloseTo(target[0], 1)
    expect(h.anchor('web')).toEqual(setup().anchor('web'))
    h.endArrange(DWELL_MS * 3)
    expect(h.arranging).toBe(false)
    expect(run(h, lookAt(target), DWELL_MS * 3, DWELL_MS * 4 + 100)).toContain('Philippe')
    h.setCustom({})
    h.layout(screen, 10)
    expect(h.anchor('chat')).toEqual(home)
  })

  it('Esc while holding puts the icon back and saves nothing', () => {
    const h = setup()
    const moved: string[] = []
    h.onArranged = id => moved.push(id)
    h.startArrange(0)
    const home = h.anchor('chat')
    run(h, lookAt(home), 0, 100)
    h.dragStart(100)
    run(h, lookAt([home[0] + 6, home[1], 0]), 150, 300)
    expect(h.anchor('chat')[0]).toBeCloseTo(home[0] + 6, 1)
    h.dragCancel(300)
    expect(h.dragging).toBe(false)
    expect(h.anchor('chat')).toEqual(home)
    expect(moved).toEqual([])
    expect(run(h, lookAt(home), 350, 400)).toContain('move cancelled')
  })

  it('says to look at an icon first when nothing is in the box', () => {
    const h = setup()
    h.startArrange(0)
    expect(run(h, laptop(), 0, 100)).toContain('look at an icon, hold to move it')
    expect(h.dragStart(100)).toBe(false)
    expect(run(h, laptop(), 150, 200)).toContain('look at an icon first')
  })
})

describe('halo corner icon', () => {
  it('names the open card when on, and keeps the top rows clear of the icon', async () => {
    const { ICON_TEXT_RIGHT } = await import('../shared/icons')
    const h = setup()
    h.cornerIcon = true
    h.add(item('chat', { from: 'Philippe with a very long name that would run all the way across the card' }))
    open(h, 'chat')
    expect(h.iconSlot).toBe('chat')
    const glyphs = layoutFrame(composeFrame(h.card()))
    expect(glyphs.some(g => g.y === 0)).toBe(true)
    for (const g of glyphs.filter(g => g.y < 54)) expect(g.x).toBeLessThan(ICON_TEXT_RIGHT)
  })

  it('wraps the text around the icon instead of cutting the first line', async () => {
    const { ICON_TEXT_RIGHT } = await import('../shared/icons')
    const text = 'Factory Innovation Week Tokyo 2027, Wearable Expo. AR and wearable devices at Tokyo Big Sight.'
    const h = setup()
    h.cornerIcon = true
    h.add(item('events', { text, meta: 'Feb 17-19, 2027 · Tokyo' }))
    open(h, 'events')
    const items = h.card()
    const body = items.filter(i => i.align === 'left' && i.y > 0 && i.y < rowY(4)).map(i => i.text)
    expect(body.join(' ')).toBe(`${text} Feb 17-19, 2027 · Tokyo`)
    for (const g of layoutFrame(composeFrame(items)).filter(g => g.y < 54)) expect(g.x).toBeLessThan(ICON_TEXT_RIGHT)
  })

  it('wraps the last answer on an empty card instead of cutting it', () => {
    const long = 'Yes, still on. 5 pm Thursday works best for me, and I will bring the second pair of glasses.'
    const h = setup()
    h.add(item('chat', { fallback: { summary: 'Thursday?', drafts: [long] } }))
    const t = open(h, 'chat')
    expect(h.tap(t)).toBe(true)
    const rows = h.card().filter(i => i.align === 'left' && i.y >= rowY(3) && i.y < rowY(7)).map(i => i.text)
    expect(rows.length).toBeGreaterThan(1)
    expect(rows.join(' ')).toBe(`last: sent "${long}" (Philippe)`)
  })

  it("ends the card text with '...' when it runs past its rows", () => {
    const h = setup()
    h.cornerIcon = true
    h.add(item('events', { text: 'word '.repeat(80).trim() }))
    open(h, 'events')
    const body = h.card().filter(i => i.align === 'left' && i.y > 0 && i.y < rowY(4)).map(i => i.text)
    expect(body).toHaveLength(3)
    expect(body[2].endsWith('...')).toBe(true)
  })

  it('names nothing when off, or when no card is open', () => {
    const h = setup()
    h.add(item('chat'))
    open(h, 'chat')
    expect(h.iconSlot).toBeNull()
    h.cornerIcon = true
    run(h, laptop(), 0, 2000)
    expect(h.open).toBeNull()
    expect(h.iconSlot).toBeNull()
  })
})
