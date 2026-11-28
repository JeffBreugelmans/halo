import { describe, expect, it } from 'vitest'
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk'
import { Display } from './display'

/** A bridge that records the page calls and says yes to everything. */
function fakeBridge() {
  const calls: { call: string; arg: { menuObject?: { menuItems?: { itemName?: string; itemID?: number }[] } } }[] = []
  const bridge = {
    createStartUpPageContainer: async (arg: never) => { calls.push({ call: 'create', arg }); return 0 },
    rebuildPageContainer: async (arg: never) => { calls.push({ call: 'rebuild', arg }); return true },
    updateImageRawData: async () => 'success',
    textContainerUpgrade: async () => true,
  } as unknown as EvenAppBridge
  return { bridge, calls }
}

describe('Display context menu', () => {
  it('goes on the create and on every rebuild, since a rebuild without it drops our items', async () => {
    const { bridge, calls } = fakeBridge()
    const d = new Display(bridge, { menu: [{ id: 1, name: 'Arrange icons' }] })
    await d.create('seed')
    await d.showImage([0, 1, 2], { x: 500, y: 0, w: 48, h: 48 })
    await d.resync('frame')
    expect(calls.map(c => c.call)).toEqual(['create', 'rebuild', 'rebuild'])
    for (const c of calls) {
      expect(c.arg.menuObject?.menuItems?.map(m => [m.itemID, m.itemName])).toEqual([[1, 'Arrange icons']])
    }
  })

  it('changes a label with one rebuild that keeps the text and the image container', async () => {
    const { bridge, calls } = fakeBridge()
    const d = new Display(bridge, { menu: [{ id: 1, name: 'Arrange icons' }] })
    await d.create('seed')
    await d.showImage([0, 1, 2], { x: 500, y: 0, w: 48, h: 48 })
    expect(await d.setMenu([{ id: 1, name: 'Save arrangement' }])).toBe('ok')
    const last = calls.at(-1)!.arg as { menuObject?: { menuItems?: { itemName?: string }[] }; imageObject?: unknown[]; containerTotalNum?: number }
    expect(last.menuObject?.menuItems?.map(m => m.itemName)).toEqual(['Save arrangement'])
    expect(last.imageObject).toHaveLength(1)
    expect(last.containerTotalNum).toBe(2)
    // Later rebuilds keep the new label.
    await d.resync('frame')
    expect(calls.at(-1)!.arg.menuObject?.menuItems?.map(m => m.itemName)).toEqual(['Save arrangement'])
  })

  it('sends no menu when there is none', async () => {
    const { bridge, calls } = fakeBridge()
    const d = new Display(bridge)
    await d.create('seed')
    await d.resync('frame')
    for (const c of calls) expect(c.arg.menuObject).toBeUndefined()
  })
})
