import { describe, expect, it } from 'vitest'
import { composeFrame } from '../shared/hud'
import { GRAB_GESTURE_AFTER_MS, GRAB_GRACE_MS, Grab, type GrabCard } from './grab'

const card: GrabCard = { id: 'g1', what: 'UnitedXR logo', where: 'conferences · data/logos/unitedxr.png', verb: 'save' }
const flush = () => new Promise(r => setTimeout(r, 0))

function setup(plan: GrabCard | { error: string } = card) {
  const said: string[] = []
  const acts: [string, boolean | undefined][] = []
  const g = new Grab(async s => { said.push(s); return plan }, async (id, cancel) => { acts.push([id, cancel]); return { ok: true, line: 'saved on branch halo/unitedxr' } })
  return { g, said, acts }
}

describe('look and grab (glasses side)', () => {
  it('point, say, confirm with a nod, then it saves after the grace time', async () => {
    const { g, said, acts } = setup()
    expect(g.start(0)).toBe(true)
    expect(composeFrame(g.frame(10))).toContain('Look at an image on the laptop')
    g.release(1000)
    expect(g.hearing).toBe(true)
    await g.speech('Use this logo for UnitedXR.', 1500)
    expect(said).toEqual(['Use this logo for UnitedXR.'])
    const text = composeFrame(g.frame(1600))
    expect(text).toContain('UnitedXR logo')
    expect(text).toContain('to conferences · data/logos/unitedxr.png')
    expect(text).toContain('nod to save')
    // A nod right as the card appears doesn't count.
    expect(g.gesture('nod', 1600)).toBe(false)
    expect(g.gesture('nod', 1500 + GRAB_GESTURE_AFTER_MS)).toBe(true)
    expect(composeFrame(g.frame(2200))).toContain('saving... tap to cancel')
    expect(acts).toEqual([])
    g.frame(2100 + GRAB_GRACE_MS + 10)
    await flush()
    expect(acts).toEqual([['g1', undefined]])
    expect(composeFrame(g.frame(4000))).toContain('saved on branch halo/unitedxr')
  })

  it('nothing is saved without the confirm: shake cancels, and so does a tap while it waits', async () => {
    const a = setup()
    a.g.start(0); a.g.release(500); await a.g.speech('for UnitedXR', 600)
    expect(a.g.gesture('shake', 600 + GRAB_GESTURE_AFTER_MS)).toBe(true)
    expect(composeFrame(a.g.frame(1300))).toContain('cancelled · nothing saved')
    a.g.frame(9000)
    await flush()
    expect(a.acts).toEqual([['g1', true]])

    const b = setup({ ...card, verb: 'send', where: 'Telegram · your chat' })
    b.g.start(0); b.g.release(500); await b.g.speech('send it to halobot', 600)
    expect(composeFrame(b.g.frame(700))).toContain('nod to send')
    b.g.tap(800) // tap confirms the card...
    expect(composeFrame(b.g.frame(900))).toContain('sending... tap to cancel')
    b.g.tap(1000) // ...and a second tap cancels while it waits
    expect(composeFrame(b.g.frame(1100))).toContain('nothing sent')
    b.g.frame(5000)
    await flush()
    expect(b.acts).toEqual([['g1', true]])
  })

  it('says what went wrong: nothing heard, no image, too short a hold, no extension', async () => {
    const a = setup({ error: 'no image under the dot' })
    a.g.start(0); a.g.release(800); await a.g.speech('for FOSDEM', 900)
    expect(composeFrame(a.g.frame(1000))).toContain('no image under the dot')
    expect(a.g.state).toBe('idle')

    const b = setup()
    b.g.start(0); b.g.release(800); await b.g.speech('', 900)
    expect(composeFrame(b.g.frame(1000))).toContain("didn't catch that")

    const c = setup()
    c.g.start(0); c.g.release(100)
    expect(c.g.hearing).toBe(false)
    expect(composeFrame(c.g.frame(200))).toContain('say where it goes')

    const d = setup()
    d.g.extension = false
    d.g.start(0)
    expect(composeFrame(d.g.frame(10))).toContain('No browser extension connected.')
  })

  it('one grab at a time', () => {
    const { g } = setup()
    expect(g.start(0)).toBe(true)
    expect(g.start(10)).toBe(false)
  })
})
