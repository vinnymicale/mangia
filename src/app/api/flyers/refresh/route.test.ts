import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
import fixture from '@/lib/flyer/__fixtures__/market-basket.json'

const guardedFetch = vi.hoisted(() => vi.fn())
vi.mock('@/lib/import/fetchGuard', () => ({ guardedFetch }))

let cleanup: () => void
let POST: (request: Request) => Promise<Response>

beforeAll(async () => {
  const testDb = createTestDatabase()
  process.env.DATABASE_URL = testDb.url
  cleanup = testDb.cleanup
  ;({ POST } = await import('./route'))
})
beforeEach(() => {
  // In braces: a function returned from beforeEach is run as its teardown.
  guardedFetch.mockReset()
})
afterAll(() => cleanup())

const post = (body?: unknown) =>
  POST(new Request('http://x/api/flyers/refresh', {
    method: 'POST', body: body === undefined ? undefined : JSON.stringify(body),
  }))

// What the model does with a flyer is judge.test.ts's subject.
vi.mock('@/lib/flyer/judge', () => ({ judgeMaybes: async () => 0 }))

describe('POST /api/flyers/refresh', () => {
  it('downloads the flyer when nothing is sent', async () => {
    guardedFetch.mockResolvedValue(Response.json(fixture))
    const response = await post()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ items: fixture.products.length - 1, skipped: 0 })
    expect(guardedFetch.mock.calls[0][0]).toContain('shopmarketbasket.com')
  })

  it('uses a pasted flyer without going to the store', async () => {
    const response = await post({ payload: fixture })
    expect(response.status).toBe(200)
    expect(guardedFetch).not.toHaveBeenCalled()
  })

  it('says why a download failed', async () => {
    guardedFetch.mockRejectedValue(new Error('HTTP 403'))
    const response = await post({})
    expect(response.status).toBe(502)
    expect((await response.json()).error).toContain('HTTP 403')
  })

  it('refuses something that is not the flyer', async () => {
    const response = await post({ payload: { hello: 'world' } })
    expect(response.status).toBe(422)
  })
})
