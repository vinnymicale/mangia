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
