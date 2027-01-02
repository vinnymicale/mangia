import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'

const guardedFetch = vi.hoisted(() => vi.fn())
vi.mock('@/lib/import/fetchGuard', () => ({ guardedFetch }))

let cleanup: () => void
let route: typeof import('./route')
let config: typeof import('@/lib/config')

beforeAll(async () => {
  const testDb = createTestDatabase()
  process.env.DATABASE_URL = testDb.url
  cleanup = testDb.cleanup
  route = await import('./route')
  config = await import('@/lib/config')
})
beforeEach(() => {
  guardedFetch.mockReset()
})
afterAll(() => cleanup())

const put = (body: unknown) =>
  route.PUT(new Request('http://x/api/flyers/store', { method: 'PUT', body: JSON.stringify(body) }))

// Cut down from the directory's own pages.
const SITEMAP = ['ma', 'ma/quincy', 'ma/quincy/65-newport-avenue', 'ma/quincy/495-southern-artery', 'ma/quincy/495-southern-artery/delivery', 'ct/berlin/1135-farmington-avenue']
  .map((path) => `<url><loc>https://stores.stopandshop.com/${path}</loc></url>`)
  .join('\n')
const BRANCH = `
  <address itemprop="address"><meta itemprop="addressLocality" content="Quincy" />
  <meta itemprop="streetAddress" content="495 Southern Artery" />
  <abbr itemprop="addressRegion">MA</abbr> <span itemprop="postalCode">02169</span></address>
  <address><span class="c-address-postal-code">02171</span></address>`

describe('/api/flyers/store', () => {
  it('lists the branches, and not the pages around them', async () => {
    guardedFetch.mockResolvedValue(new Response(SITEMAP))
    expect(await (await route.GET()).json()).toEqual({
      branches: [
        { path: 'ct/berlin/1135-farmington-avenue', label: 'Berlin, CT: 1135 Farmington Avenue' },
        { path: 'ma/quincy/65-newport-avenue', label: 'Quincy, MA: 65 Newport Avenue' },
        { path: 'ma/quincy/495-southern-artery', label: 'Quincy, MA: 495 Southern Artery' },
      ],
    })
  })

  it('says so when the directory cannot be read', async () => {
    guardedFetch.mockRejectedValue(new Error('HTTP 403'))
    const response = await route.GET()
    expect(response.status).toBe(502)
    expect((await response.json()).error).toContain('HTTP 403')
  })

  it('saves the store, then a branch by its own address', async () => {
    expect((await put({ store: 'stop-and-shop' })).status).toBe(200)
    guardedFetch.mockResolvedValue(new Response(BRANCH))
    expect((await put({ branch: 'ma/quincy/495-southern-artery' })).status).toBe(200)
    expect(await config.getChosenStore()).toMatchObject({
      id: 'stop-and-shop', ready: true, locationKey: '495 Southern Artery, Quincy, MA 02169',
    })
  })

  it('takes a ZIP code alone, and keeps the old location when a page has no address', async () => {
    expect((await put({ zip: '01801' })).status).toBe(200)
    guardedFetch.mockResolvedValue(new Response('<p>Moved</p>'))
    expect((await put({ branch: 'ma/quincy/gone' })).status).toBe(502)
    expect((await config.getChosenStore()).locationKey).toBe('ZIP code 01801')
  })

  it.each([{}, { store: 'shaws' }, { zip: '1' }, { branch: '../admin' }, { branch: 'ma/quincy/x?y' }])(
    'refuses %j',
    async (body) => {
      expect((await put(body)).status).toBe(400)
      expect(guardedFetch).not.toHaveBeenCalled()
    },
  )
})
