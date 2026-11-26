import { describe, expect, it, vi } from 'vitest'
import { normalize, rotationFromEuler, sub, yawPitchFromDir, type Pose, type Vec3 } from '../shared/math'
import { GLYPH, composeFrame } from '../shared/hud'
import type { AssistRequest } from '../shared/protocol'
import { screenPoint, type HudModel, type ScreenSetup } from './geometry'
import { DWELL_MS, GESTURE_AFTER_MS, Halo, RELEASE_MS, SEEN_MS, matchChoice, type AssistFn } from './halo'
import { FILM_SCRIPT, MockFeed, SCRIPT, SCRIPTS, SLOTS, followUp, type HaloItem } from './haloSources'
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
  id: `${slot}-1`, slot, from: 'Maya', text: 'Are we still on for Thursday? 3 or 5 pm.', at: 0,
  fallback: { summary: 'Maya asks about Thursday, 3 or 5 pm.', drafts: ['Yes, 3 pm works', '5 pm is better'] }, ...over,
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

describe('halo icons and arrows', () => {
  it('points an edge arrow at a slot with an unseen item, and drops it once read', () => {
    const h = setup()
    h.add(item('chat'))
    const before = run(h, laptop(), 0, 200)
    expect(before).toContain('< chat')
    const t = open(h, 'chat', 300)
    const after = run(h, laptop(), t, t + RELEASE_MS + 300)
    expect(h.open).toBeNull()
    expect(after).not.toContain('< chat')
  })

  it('shows a pending count on the icon you are near', () => {
    const h = setup()
    h.add(item('chat'))
    h.add(item('chat', { id: 'chat-2' }))
    // Slightly off the icon: close enough to see it, not enough to open it.
    const a = h.anchor('chat')
    const text = run(h, lookAt([a[0] + 6, a[1] + 4, 0]), 0, 400)
    expect(text).toContain(`${GLYPH.dot} chat 2`)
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
    expect(text).toContain('chat · Maya')
    expect(text).toContain('Maya asks about Thursday')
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
    expect(text).toContain('sent to Maya')
  })

  it('asks Claude for a brief when an item arrives, and uses its answer', async () => {
    const calls: AssistRequest[] = []
    const h = setup(async r => {
      calls.push(r)
      return { summary: 'Maya needs a time for Thursday.', say: '', drafts: ['3 pm is good', 'Make it 5'] }
    })
    h.add(item('chat'))
    await flush()
    expect(calls[0]).toMatchObject({ kind: 'brief', slot: 'chat', from: 'Maya', history: [] })
    const text = run(h, lookAt(h.anchor('chat')), 0, DWELL_MS + 100)
    expect(text).toContain('Maya needs a time for Thursday.')
    expect(text).toContain(`${GLYPH.diamond} 3 pm is good`)
    expect(h.current()?.brief.by).toBe('claude')
  })

  it('hold to talk: keeps the card open, and what you said becomes the first draft', async () => {
    const calls: AssistRequest[] = []
    const h = setup(async r => {
      calls.push(r)
      return r.kind === 'talk'
        ? { summary: 'You want 5 pm.', say: 'I will tell her 5 pm works.', drafts: ['5 pm works for me, see you then', 'Yes, 3 pm works'] }
        : { summary: 'Maya asks about Thursday.', say: '', drafts: ['Yes, 3 pm works'] }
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

  it('cannot be talked to', () => {
    const h = setup()
    h.add(ev(1))
    const t = open(h, 'events')
    expect(h.canTalk).toBe(false)
    expect(h.talkStart(t)).toBe(false)
  })
})

describe('halo away list', () => {
  it('lists what waits when there is no face', () => {
    const h = setup()
    h.add(item('chat'))
    h.add({ id: 'r', slot: 'repo', from: 'spatialG2 agent', text: 'Open a PR?', at: 0 })
    const text = composeFrame(h.frame(null, hud, 0))
    expect(text).toContain('away · 2 waiting')
    expect(text).toContain('chat  Maya:')
    expect(text).toContain('repo  spatialG2 agent: Open a PR?')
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
    expect(f.due(6000 + 14_000).some(i => i.from === 'Maya' && /glasses/.test(i.text))).toBe(false)
    expect(f.due(6000 + 15_000).some(i => i.from === 'Maya' && /glasses/.test(i.text))).toBe(true)
  })

  it('plays the demo-video timeline with no follow-ups and nothing in the repo slot', () => {
    const f = new MockFeed()
    f.use('film')
    f.restart(0)
    expect(f.due(7999)).toEqual([])
    expect(f.due(8000).map(i => i.from)).toEqual(['Maya'])
    expect(f.due(41_200).map(i => i.slot)).toEqual(['events', 'events', 'events'])
    f.report({ id: 'm1', slot: 'chat', from: 'Maya', text: 'x', at: 0 }, { do: 'send', text: 'Yes, 3 pm works' }, 9000)
    const rest = f.due(300_000)
    expect(rest.map(i => i.slot)).toEqual(['web', 'spark', 'chat'])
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
    expect(f.due(300_000).map(i => i.slot)).toEqual(['events', 'events', 'events', 'web', 'spark'])
    expect(FILM_SCRIPT.filter(s => s.slot === 'events').map(s => s.text.split('.')[0]))
      .toEqual(['Factory Innovation Week Tokyo 2027, Wearable Expo', 'AI EXPO KOREA 2027', 'FOSDEM 2027'])
  })

  it('follows up on the repo agent only when you asked for the PR', () => {
    const repo = { id: 'r', slot: 'repo', from: 'agent', text: 'PR?', at: 0 }
    expect(followUp(repo, { do: 'send', text: 'Open the PR' })).not.toBeNull()
    expect(followUp(repo, { do: 'send', text: 'Finish the away list first' })).toBeNull()
    expect(followUp(repo, { do: 'skip' })).toBeNull()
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

  it('sees a shake: yaw both ways and back, pitch still', () => {
    expect(feed(new HeadGestures(), t => [10 * Math.sin((2 * Math.PI * Math.min(t, 600)) / 600), 0.5], 700)).toBe('shake')
  })

  it('does not take a slow look down at the keyboard for a nod', () => {
    expect(feed(new HeadGestures(), t => [0, -Math.min(15, t / 40)], 1500)).toBeNull()
  })

  it('does not take a head turn toward an icon for a shake', () => {
    expect(feed(new HeadGestures(), t => [Math.min(25, t / 20), 0], 1200)).toBeNull()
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
