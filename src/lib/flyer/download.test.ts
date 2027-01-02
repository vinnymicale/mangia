import { beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadFlyer } from './download'
import { chosenStore } from './stores'

const guardedFetch = vi.hoisted(() => vi.fn())
vi.mock('@/lib/import/fetchGuard', () => ({ guardedFetch }))

const HOUR = 3_600_000
const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString()
const ad = (id: number, from: number, to: number, merchant_id = 2393) => ({
  id, name: 'Weekly Ad', merchant_id, valid_from: at(from), valid_to: at(to),
})
const quincy = chosenStore('stop-and-shop', { zip: '02169' })

let failing: (id: number, attempt: number) => boolean
const attempts = new Map<number, number>()

beforeEach(() => {
  failing = () => false
  attempts.clear()
  guardedFetch.mockReset()
  guardedFetch.mockImplementation(async (url: string) => {
    const path = new URL(url).pathname
    if (path.endsWith('/flyers')) {
      return Response.json({ flyers: [ad(1, -5, 5, 99), ad(2, 20, 90), ad(3, -5, 5)] })
    }
    if (path.endsWith('/flyers/3')) {
      return Response.json({ items: Array.from({ length: 20 }, (_, i) => ({ id: 100 + i })) })
    }
    const id = Number(path.split('/').at(-1))
    attempts.set(id, (attempts.get(id) ?? 0) + 1)
    if (failing(id, attempts.get(id)!)) throw new Error('HTTP 500')
    return Response.json({ item: { id } })
  })
})

describe('downloadFlyer for Stop & Shop', () => {
  it('takes the ad running now for the ZIP code, and every product in order', async () => {
    const { flyer, items } = (await downloadFlyer(quincy)) as { flyer: { id: number }; items: { id: number }[] }
    expect(guardedFetch.mock.calls[0][0]).toContain('postal_code=02169')
    expect(flyer.id).toBe(3)
    expect(items.map((item) => item.id)).toEqual(Array.from({ length: 20 }, (_, i) => 100 + i))
  })

  it('tries a product again, and goes without one that still fails', async () => {
    failing = (id, attempt) => id === 105 || (id === 106 && attempt === 1)
    const { items } = (await downloadFlyer(quincy)) as { items: unknown[] }
    expect(items[5]).toBeNull()
    expect(items[6]).toEqual({ id: 106 })
  })

  it('gives up when much of it is missing', async () => {
    failing = (id) => id < 103
    await expect(downloadFlyer(quincy)).rejects.toThrow('too many products')
  })

  it('needs a location, and a flyer there', async () => {
    await expect(downloadFlyer(chosenStore('stop-and-shop', null))).rejects.toThrow('Choose which Stop & Shop')
    guardedFetch.mockResolvedValue(Response.json({ flyers: [] }))
    await expect(downloadFlyer(quincy)).rejects.toThrow('no current Stop & Shop flyer for ZIP code 02169')
  })
})
