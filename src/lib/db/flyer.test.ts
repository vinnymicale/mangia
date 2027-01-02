import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
import fixture from '@/lib/flyer/__fixtures__/market-basket.json'
import { parseFlyer } from '@/lib/flyer/parse'
import type * as FlyerModule from './flyer'
import type { db as Db } from './client'

let cleanup: () => void
let db: typeof Db
let saveFlyer: typeof FlyerModule.saveFlyer
let getLatestFlyer: typeof FlyerModule.getLatestFlyer

beforeAll(async () => {
  const testDb = createTestDatabase()
  process.env.DATABASE_URL = testDb.url
  cleanup = testDb.cleanup
  ;({ saveFlyer, getLatestFlyer } = await import('./flyer'))
  ;({ db } = await import('./client'))
})
beforeEach(() => db.flyer.deleteMany())
afterAll(() => cleanup())

const parsed = () => parseFlyer(structuredClone(fixture))

describe('saveFlyer', () => {
  it('loads twice without duplicating, and keeps row ids', async () => {
    const first = await saveFlyer(parsed())
    const before = await db.flyerItem.findMany({ orderBy: { externalId: 'asc' } })

    const again = parsed()
    again.items[0].priceText = '1.00'
    const second = await saveFlyer(again)

    expect(second.id).toBe(first.id)
    expect(await db.flyer.count()).toBe(1)
    const after = await db.flyerItem.findMany({ orderBy: { externalId: 'asc' } })
    expect(after.map((r) => r.id)).toEqual(before.map((r) => r.id))
    expect(after.find((r) => r.externalId === again.items[0].externalId)?.priceText).toBe('1.00')
  })

  it('drops a product the store took out', async () => {
    await saveFlyer(parsed())
    const smaller = parsed()
    const gone = smaller.items.pop()!
    await saveFlyer(smaller)
    expect(await db.flyerItem.count({ where: { externalId: gone.externalId } })).toBe(0)
    expect(await db.flyerItem.count()).toBe(smaller.items.length)
  })

  it('keeps the last four flyers', async () => {
    for (let week = 0; week < 6; week += 1) {
      await saveFlyer({
        ...parsed(),
        startsOn: new Date(Date.UTC(2026, 9, 4 + week * 7)),
        endsOn: new Date(Date.UTC(2026, 9, 10 + week * 7)),
      })
    }
    const kept = await db.flyer.findMany({ orderBy: { startsOn: 'asc' } })
    expect(kept.map((f) => f.startsOn.toISOString().slice(0, 10))).toEqual([
      '2026-10-18', '2026-10-25', '2026-11-01', '2026-11-08',
    ])
    expect((await getLatestFlyer())?.id).toBe(kept[3].id)
  })
})

describe('the chosen store', () => {
  const QUINCY = JSON.stringify({ zip: '02169', address: { street: '495 Southern Artery', city: 'Quincy', state: 'MA' } })
  const WOBURN = JSON.stringify({ zip: '01801' })

  it('is the only one prices are read from, down to the branch', async () => {
    const { applySettings, getChosenStore } = await import('@/lib/config')
    const { getFlyerForWeek } = await import('./flyer')
    const week = new Date('2026-12-14T00:00:00Z')
    const seen = async () => [(await getLatestFlyer())?.id, (await getFlyerForWeek(week, week))?.id]

    const basket = await saveFlyer(parsed())
    await applySettings({ 'shop.store': 'stop-and-shop' })
    expect((await getChosenStore()).ready).toBe(false)
    expect(await seen()).toEqual([undefined, undefined])

    await applySettings({ 'shop.location': QUINCY })
    expect((await getChosenStore()).locationKey).toBe('495 Southern Artery, Quincy, MA 02169')
    const quincy = await saveFlyer(parsed())
    expect(await seen()).toEqual([quincy.id, quincy.id])

    // The same dates at another branch are another flyer.
    await applySettings({ 'shop.location': WOBURN })
    expect(await seen()).toEqual([undefined, undefined])
    const woburn = await saveFlyer(parsed())
    expect(woburn.id).not.toBe(quincy.id)

    await applySettings({ 'shop.location': QUINCY })
    expect(await seen()).toEqual([quincy.id, quincy.id])
    await applySettings({ 'shop.store': 'market-basket' })
    expect(await seen()).toEqual([basket.id, basket.id])
  })

  it('refuses a store or location that is not one', async () => {
    const { applySettings } = await import('@/lib/config')
    await expect(applySettings({ 'shop.store': 'shaws' })).rejects.toThrow('Unknown store')
    await expect(applySettings({ 'shop.location': '{"zip":"2169"}' })).rejects.toThrow('not a store location')
  })
})
