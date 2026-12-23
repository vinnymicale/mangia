import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'

vi.mock('@/lib/llm', () => ({
  getProvider: vi.fn(),
}))

vi.mock('@/lib/import/webImporter', () => ({
  importFromUrl: vi.fn(),
}))

vi.mock('@/lib/import/videoImporter', () => ({
  importFromVideo: vi.fn(),
}))

import { getProvider } from '@/lib/llm'
import type { RecipeDraft } from '@/lib/llm/types'
import { importFromUrl } from '@/lib/import/webImporter'
import { importFromVideo } from '@/lib/import/videoImporter'
import { POST as parseRoute } from './parse-ingredients/route'
import { POST as cleanRoute } from './clean-ingredients/route'
import { POST as importRoute } from './import/route'

function post(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function del(url: string): Request {
  return new Request(url, { method: 'DELETE' })
}

function patch(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}
let cleanup: () => void

// The db singleton binds DATABASE_URL at construction, once for the whole
// file, so there is exactly one test database and one cleanup here. Creating a
// second one per describe unlinks the live file: SQLITE_READONLY_DBMOVED.
beforeAll(() => {
  const testDb = createTestDatabase()
  process.env.DATABASE_URL = testDb.url
  cleanup = testDb.cleanup
})

afterAll(() => cleanup())


describe('POST /api/parse-ingredients', () => {
  it('parses a blob without calling the LLM', async () => {
    const response = await parseRoute(
      post('http://x/api/parse-ingredients', { text: '2 cups flour\n1 tsp salt' }),
    )
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.ingredients).toHaveLength(2)
    expect(body.ingredients[0].ingredient).toBe('flour')
    expect(getProvider).not.toHaveBeenCalled()
  })

  it('rejects a missing text field', async () => {
    const response = await parseRoute(post('http://x/api/parse-ingredients', {}))
    expect(response.status).toBe(400)
  })
})

describe('POST /api/clean-ingredients', () => {
  beforeEach(() => {
    vi.mocked(getProvider).mockReset()
  })

  it('sends only the requested lines to the provider', async () => {
    const parseIngredientLines = vi.fn().mockResolvedValue([
      {
        quantity: 1, unit: 'tablespoon', ingredient: 'olive oil', note: null,
        rawText: 'a good glug of olive oil', confidence: 'high',
      },
    ])
    vi.mocked(getProvider).mockResolvedValue({
      name: 'test', extractRecipe: vi.fn(), parseIngredientLines,
      extractRecipeFromImage: vi.fn(), extractRecipeFromVideo: vi.fn(),
      matchFoods: vi.fn(), estimateUnitWeights: vi.fn(), estimateNutrition: vi.fn(), judgeFlyerPairs: vi.fn(),
    })

    const response = await cleanRoute(
      post('http://x/api/clean-ingredients', { lines: ['a good glug of olive oil'] }),
    )
    expect(response.status).toBe(200)
    expect(parseIngredientLines).toHaveBeenCalledWith(['a good glug of olive oil'])
    const body = await response.json()
    expect(body.ingredients[0].ingredient).toBe('olive oil')
  })

  it('rejects an empty line list', async () => {
    const response = await cleanRoute(post('http://x/api/clean-ingredients', { lines: [] }))
    expect(response.status).toBe(400)
  })

  it('returns 502 when the provider fails', async () => {
    vi.mocked(getProvider).mockResolvedValue({
      name: 'test',
      extractRecipe: vi.fn(),
      extractRecipeFromImage: vi.fn(),
      extractRecipeFromVideo: vi.fn(),
      parseIngredientLines: vi.fn().mockRejectedValue(new Error('quota exceeded')),
      matchFoods: vi.fn(),
      estimateUnitWeights: vi.fn(),
      estimateNutrition: vi.fn(),
      judgeFlyerPairs: vi.fn(),
    })
    const response = await cleanRoute(
      post('http://x/api/clean-ingredients', { lines: ['a glug of oil'] }),
    )
    expect(response.status).toBe(502)
    const body = await response.json()
    expect(body.error).toContain('quota exceeded')
  })
})

describe('POST /api/import', () => {
  const DRAFT: RecipeDraft = {
    title: 'Cacio e Pepe',
    description: null,
    instructions: '1. Boil.',
    servings: null,
    prepMinutes: null,
    cookMinutes: null,
    ingredients: [],
    tags: [],
  }

  beforeEach(() => {
    vi.mocked(importFromUrl).mockReset()
    vi.mocked(importFromVideo).mockReset()
  })

  // The client sends one URL box for both kinds, so this dispatch is the only
  // thing deciding whether a link is watched or scraped.
  it.each([
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ',
    'https://www.instagram.com/reel/CxYzAbCdEfG/',
    'https://www.tiktok.com/@chef/video/7212345678901234567',
  ])('routes %s to the video importer', async (url) => {
    vi.mocked(importFromVideo).mockResolvedValue({
      draft: DRAFT, method: 'video-caption', sourceUrl: url,
    })

    const response = await importRoute(post('http://x/api/import', { url }))

    expect(response.status).toBe(200)
    expect(importFromVideo).toHaveBeenCalledWith(url)
    expect(importFromUrl).not.toHaveBeenCalled()
  })

  it.each([
    'https://www.seriouseats.com/perfect-pan-pizza',
    // A channel page is on a video host but carries no recipe to watch.
    'https://www.youtube.com/@somechannel',
  ])('routes %s to the page importer', async (url) => {
    vi.mocked(importFromUrl).mockResolvedValue({
      draft: DRAFT, method: 'jsonld', sourceUrl: url,
    })

    const response = await importRoute(post('http://x/api/import', { url }))

    expect(response.status).toBe(200)
    expect(importFromUrl).toHaveBeenCalledWith(url)
    expect(importFromVideo).not.toHaveBeenCalled()
  })

  it('passes the method through so the form can say how it read the video', async () => {
    vi.mocked(importFromVideo).mockResolvedValue({
      draft: DRAFT, method: 'video-model', sourceUrl: 'https://youtu.be/abc',
    })

    const response = await importRoute(
      post('http://x/api/import', { url: 'https://youtu.be/abc' }),
    )

    expect(await response.json()).toEqual({
      draft: DRAFT, method: 'video-model', sourceUrl: 'https://youtu.be/abc',
    })
  })

  it('rejects a missing url field', async () => {
    const response = await importRoute(post('http://x/api/import', {}))
    expect(response.status).toBe(400)
    expect(importFromVideo).not.toHaveBeenCalled()
    expect(importFromUrl).not.toHaveBeenCalled()
  })

  // The ladder's final message names what actually failed, so it has to survive
  // the trip to the client rather than being flattened to a generic 502 body.
  it('surfaces the importer failure as a 502 carrying its message', async () => {
    vi.mocked(importFromVideo).mockRejectedValue(
      new Error('That video could not be read: the download timed out'),
    )

    const response = await importRoute(
      post('http://x/api/import', { url: 'https://vm.tiktok.com/ZMabcdef/' }),
    )

    expect(response.status).toBe(502)
    expect((await response.json()).error).toMatch(/timed out/)
  })
})

describe('POST /api/plan/import', () => {
  let planImport: typeof import('@/app/api/plan/import/route').POST
  let db: typeof import('@/lib/db/client').db

  const payload = {
    version: 1,
    route: 'api' as const,
    exportedAt: '2026-11-26T00:00:00.000Z',
    items: [
      { name: 'Chicken Tikka Masala', quantity: 1, kind: 'recipe' as const },
      { name: 'Blueberries', quantity: 2, kind: 'grocery' as const },
    ],
  }

  function body(extra: Record<string, unknown>) {
    return post('http://x/api/plan/import', { weekStart: '2026-11-23', payload, ...extra })
  }

  beforeAll(async () => {
    ;({ POST: planImport } = await import('@/app/api/plan/import/route'))
    ;({ db } = await import('@/lib/db/client'))
  })

  beforeEach(async () => {
    await db.planSlot.deleteMany()
    await db.planItem.deleteMany()
  })

  it('previews without writing anything', async () => {
    const response = await planImport(body({}))
    expect(response.status).toBe(200)
    const json = await response.json()
    expect(json.route).toBe('api')
    expect(json.items).toHaveLength(2)
    expect(json.counts).toMatchObject({ recipe: 1, grocery: 1 })
    expect(await db.planItem.count()).toBe(0)
  })

  it('commits the pool when asked', async () => {
    const response = await planImport(body({ commit: true }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ created: 2, updated: 0 })
    expect(await db.planItem.count()).toBe(2)
  })

  it('updates rather than duplicates on re-import', async () => {
    await planImport(body({ commit: true }))
    const again = await planImport(body({ commit: true }))
    expect(await again.json()).toEqual({ created: 0, updated: 2 })
    expect(await db.planItem.count()).toBe(2)
  })

  it('snaps a mid-week weekStart to its Monday', async () => {
    await planImport(post('http://x/api/plan/import', {
      weekStart: '2026-11-26',
      payload,
      commit: true,
    }))
    const row = await db.planItem.findFirst()
    expect(row?.weekStart.toISOString()).toBe('2026-11-23T00:00:00.000Z')
  })

  it('rejects a bad weekStart', async () => {
    const response = await planImport(body({ weekStart: 'banana' }))
    expect(response.status).toBe(400)
    expect(await db.planItem.count()).toBe(0)
  })

  // Review Focus 2: valid JSON that isn't a bookmarklet export must be
  // rejected with a message, and must never save a partial week.
  it.each([
    'not json at all',
    '{',
    '{}',
    '[]',
    JSON.stringify({ title: 'A recipe', ingredients: [] }),
  ])('rejects %s without writing', async (raw) => {
    const response = await planImport(
      new Request('http://x/api/plan/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: raw,
      }),
    )
    expect(response.status).toBe(400)
    expect((await response.json()).error).toBeTruthy()
    expect(await db.planItem.count()).toBe(0)
  })
})

describe('plan item, slot and search routes', () => {
  let createItem: typeof import('@/app/api/plan/items/route').POST
  let deleteItem: typeof import('@/app/api/plan/items/[id]/route').DELETE
  let createSlot: typeof import('@/app/api/plan/slots/route').POST
  let clearWindowRoute: typeof import('@/app/api/plan/slots/route').DELETE
  let moveSlotRoute: typeof import('@/app/api/plan/slots/[id]/route').PATCH
  let deleteSlotRoute: typeof import('@/app/api/plan/slots/[id]/route').DELETE
  let clearDayRoute: typeof import('@/app/api/plan/days/[date]/route').DELETE
  let searchRoute: typeof import('@/app/api/plan/search/route').GET
  let db: typeof import('@/lib/db/client').db

  beforeAll(async () => {
    ;({ POST: createItem } = await import('@/app/api/plan/items/route'))
    ;({ DELETE: deleteItem } = await import('@/app/api/plan/items/[id]/route'))
    ;({ POST: createSlot, DELETE: clearWindowRoute } = await import('@/app/api/plan/slots/route'))
    ;({ PATCH: moveSlotRoute, DELETE: deleteSlotRoute } = await import(
      '@/app/api/plan/slots/[id]/route'
    ))
    ;({ DELETE: clearDayRoute } = await import('@/app/api/plan/days/[date]/route'))
    ;({ GET: searchRoute } = await import('@/app/api/plan/search/route'))
    ;({ db } = await import('@/lib/db/client'))
  })

  beforeEach(async () => {
    await db.planSlot.deleteMany()
    await db.planItem.deleteMany()
  })

  const item = {
    weekStart: '2026-11-23',
    name: 'Chicken Tikka Masala',
    kind: 'recipe',
    source: 'mangia',
  }

  async function makeItem(extra: Record<string, unknown> = {}) {
    const response = await createItem(post('http://x/api/plan/items', { ...item, ...extra }))
    expect(response.status).toBe(201)
    return (await response.json()) as { id: string; name: string }
  }

  async function makeSlot(date = '2026-11-24', meal = 'dinner') {
    const created = await makeItem()
    const response = await createSlot(
      post('http://x/api/plan/slots', { itemId: created.id, date, meal }),
    )
    expect(response.status).toBe(201)
    return (await response.json()) as { id: string; itemId: string }
  }

  it('creates a pool item', async () => {
    const created = await makeItem()
    expect(created.name).toBe('Chicken Tikka Masala')
    expect(await db.planItem.count()).toBe(1)
  })

  it('refuses to send nothing, or to no week, to the plan', async () => {
    const { POST } = await import('@/app/api/plan/weeks/[week]/recipes/route')
    const send = async (week: string, body: unknown) =>
      (await POST(post('http://x', body), { params: Promise.resolve({ week }) })).status
    expect(await send('banana', { recipeIds: ['a'] })).toBe(400)
    expect(await send('2026-11-23', { recipeIds: [] })).toBe(400)
    expect(await send('2026-11-23', { recipeIds: ['gone'] })).toBe(200)
    expect(await db.planItem.count()).toBe(0)
  })

  it('snaps a mid-week weekStart to its Monday', async () => {
    const created = await makeItem({ weekStart: '2026-11-26' })
    const row = await db.planItem.findUniqueOrThrow({ where: { id: created.id } })
    expect(row.weekStart.toISOString()).toBe('2026-11-23T00:00:00.000Z')
  })

  it('rejects a body that is not JSON', async () => {
    const response = await createItem(
      new Request('http://x/api/plan/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: 'nope',
      }),
    )
    expect(response.status).toBe(400)
    expect(await db.planItem.count()).toBe(0)
  })

  // Review Focus 4: a value outside a closed set must be refused at the
  // boundary rather than stored as something nothing renders.
  it.each([
    { kind: 'dessert' },
    { source: 'tesco' },
    { name: '' },
    { weekStart: 'banana' },
  ])('rejects %o', async (bad) => {
    const response = await createItem(post('http://x/api/plan/items', { ...item, ...bad }))
    expect(response.status).toBe(400)
    expect((await response.json()).error).toBeTruthy()
    expect(await db.planItem.count()).toBe(0)
  })

  it('deletes a pool item', async () => {
    const created = await makeItem()
    const response = await deleteItem(del(`http://x/api/plan/items/${created.id}`), {
      params: Promise.resolve({ id: created.id }),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(await db.planItem.count()).toBe(0)
  })

  it('deleting a pool item takes its slots with it', async () => {
    const slot = await makeSlot()
    await deleteItem(del(`http://x/api/plan/items/${slot.itemId}`), {
      params: Promise.resolve({ id: slot.itemId }),
    })
    expect(await db.planSlot.count()).toBe(0)
  })

  it('assigns an item to a slot', async () => {
    const slot = await makeSlot()
    expect(slot.id).toBeTruthy()
    expect(await db.planSlot.count()).toBe(1)
  })

  it('appends a second item to the same slot', async () => {
    await makeSlot()
    const second = await makeSlot()
    const row = await db.planSlot.findUniqueOrThrow({ where: { id: second.id } })
    expect(row.sortOrder).toBe(1)
  })

  it.each(['brunch', '', 'DINNER'])('rejects the meal %p', async (meal) => {
    const created = await makeItem()
    const response = await createSlot(
      post('http://x/api/plan/slots', { itemId: created.id, date: '2026-11-24', meal }),
    )
    expect(response.status).toBe(400)
    expect(await db.planSlot.count()).toBe(0)
  })

  it('rejects a slot date that is not a date', async () => {
    const created = await makeItem()
    const response = await createSlot(
      post('http://x/api/plan/slots', { itemId: created.id, date: 'banana', meal: 'dinner' }),
    )
    expect(response.status).toBe(400)
  })

  it('rejects a slot for an item that is gone', async () => {
    const response = await createSlot(
      post('http://x/api/plan/slots', { itemId: 'nope', date: '2026-11-24', meal: 'dinner' }),
    )
    expect(response.status).toBe(400)
    expect((await response.json()).error).toBeTruthy()
  })

  it('moves a slot to another day and meal', async () => {
    const slot = await makeSlot()
    const response = await moveSlotRoute(
      new Request(`http://x/api/plan/slots/${slot.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ date: '2026-11-25', meal: 'lunch' }),
      }),
      { params: Promise.resolve({ id: slot.id }) },
    )
    expect(response.status).toBe(200)
    const row = await db.planSlot.findUniqueOrThrow({ where: { id: slot.id } })
    expect(row.date.toISOString()).toBe('2026-11-25T00:00:00.000Z')
    expect(row.meal).toBe('lunch')
  })

  it('404s when moving a slot that is gone', async () => {
    const response = await moveSlotRoute(
      new Request('http://x/api/plan/slots/nope', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ date: '2026-11-25', meal: 'lunch' }),
      }),
      { params: Promise.resolve({ id: 'nope' }) },
    )
    expect(response.status).toBe(404)
  })

  it('rejects a move to a meal outside the set', async () => {
    const slot = await makeSlot()
    const response = await moveSlotRoute(
      new Request(`http://x/api/plan/slots/${slot.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ date: '2026-11-25', meal: 'brunch' }),
      }),
      { params: Promise.resolve({ id: slot.id }) },
    )
    expect(response.status).toBe(400)
  })

  it('unassigns a slot without touching the pool', async () => {
    const slot = await makeSlot()
    const response = await deleteSlotRoute(del(`http://x/api/plan/slots/${slot.id}`), {
      params: Promise.resolve({ id: slot.id }),
    })
    expect(await response.json()).toEqual({ ok: true })
    expect(await db.planSlot.count()).toBe(0)
    expect(await db.planItem.count()).toBe(1)
  })

  it('clears one day', async () => {
    await makeSlot('2026-11-24')
    await makeSlot('2026-11-25')
    const response = await clearDayRoute(del('http://x/api/plan/days/2026-11-24'), {
      params: Promise.resolve({ date: '2026-11-24' }),
    })
    expect(await response.json()).toEqual({ cleared: 1 })
    expect(await db.planSlot.count()).toBe(1)
  })

  // Review Focus 5: an empty clear is a success that reports zero, not a 404.
  it('clearing an empty day reports zero', async () => {
    const response = await clearDayRoute(del('http://x/api/plan/days/2026-12-25'), {
      params: Promise.resolve({ date: '2026-12-25' }),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ cleared: 0 })
  })

  it('rejects a day that is not a date', async () => {
    const response = await clearDayRoute(del('http://x/api/plan/days/banana'), {
      params: Promise.resolve({ date: 'banana' }),
    })
    expect(response.status).toBe(400)
  })

  it('clears every planned day in the window', async () => {
    await makeSlot('2026-11-24')
    await makeSlot('2026-11-30')
    const response = await clearWindowRoute(del('http://x/api/plan/slots?from=2026-11-23&weeks=2'))
    expect(await response.json()).toEqual({ cleared: 2 })
    expect(await db.planSlot.count()).toBe(0)
    expect(await db.planItem.count()).toBe(2)
  })

  it('leaves a day outside the window alone', async () => {
    await makeSlot('2026-11-24')
    await makeSlot('2026-12-07')
    const response = await clearWindowRoute(del('http://x/api/plan/slots?from=2026-11-23&weeks=2'))
    expect(await response.json()).toEqual({ cleared: 1 })
    expect(await db.planSlot.count()).toBe(1)
  })

  it('clearing an empty window reports zero', async () => {
    const response = await clearWindowRoute(del('http://x/api/plan/slots?from=2026-11-23&weeks=2'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ cleared: 0 })
  })

  it.each(['?from=banana&weeks=2', '?from=2026-11-23&weeks=0', '?from=2026-11-23&weeks=x'])(
    'rejects the window %p',
    async (query) => {
      const response = await clearWindowRoute(del(`http://x/api/plan/slots${query}`))
      expect(response.status).toBe(400)
    },
  )

  it('returns nothing for an empty query', async () => {
    const response = await searchRoute(new Request('http://x/api/plan/search?q='))
    expect(await response.json()).toEqual({ results: [] })
  })

  it('returns names and servings only for a match', async () => {
    const { ensureFtsSchema } = await import('@/lib/db/search')
    await ensureFtsSchema()
    const recipe = await db.recipe.create({
      data: { title: 'Lemon Risotto', instructions: 'Stir.', servings: 4 },
    })
    const response = await searchRoute(new Request('http://x/api/plan/search?q=risotto'))
    const body = (await response.json()) as {
      results: { id: string; title: string; servings: number | null }[]
    }
    // Servings rides along so adding the recipe to a week carries its count;
    // still no ingredients, which is what the planner must never show.
    expect(body.results).toEqual([{ id: recipe.id, title: 'Lemon Risotto', servings: 4 }])
    await db.recipe.deleteMany()
  })

  it('returns nothing when nothing matches', async () => {
    const response = await searchRoute(new Request('http://x/api/plan/search?q=zzzzqqq'))
    expect(await response.json()).toEqual({ results: [] })
  })
})

describe('household routes', () => {
  let listRoute: typeof import('@/app/api/household/route').GET
  let createRoute: typeof import('@/app/api/household/route').POST
  let patchRoute: typeof import('@/app/api/household/[id]/route').PATCH
  let deleteRoute: typeof import('@/app/api/household/[id]/route').DELETE
  let createSlot: typeof import('@/app/api/plan/slots/route').POST
  let createItem: typeof import('@/app/api/plan/items/route').POST
  let db: typeof import('@/lib/db/client').db

  beforeAll(async () => {
    ;({ GET: listRoute, POST: createRoute } = await import('@/app/api/household/route'))
    ;({ PATCH: patchRoute, DELETE: deleteRoute } = await import('@/app/api/household/[id]/route'))
    ;({ POST: createSlot } = await import('@/app/api/plan/slots/route'))
    ;({ POST: createItem } = await import('@/app/api/plan/items/route'))
    ;({ db } = await import('@/lib/db/client'))
  })

  beforeEach(async () => {
    await db.planSlot.deleteMany()
    await db.planItem.deleteMany()
    await db.householdMember.deleteMany()
  })

  /** The id param every [id] route takes. */
  function params(id: string) {
    return { params: Promise.resolve({ id }) }
  }

  async function add(name: string): Promise<{ id: string; name: string }> {
    const response = await createRoute(post('http://x/api/household', { name }))
    return (await response.json()) as { id: string; name: string }
  }

  it('creates a member and lists them in lane order', async () => {
    await add('Vinny')
    await add('Emily')
    const body = (await (await listRoute()).json()) as { name: string; sortOrder: number }[]
    expect(body.map((m) => m.name)).toEqual(['Vinny', 'Emily'])
    expect(body.map((m) => m.sortOrder)).toEqual([0, 1])
  })

  it('rejects a blank name', async () => {
    const response = await createRoute(post('http://x/api/household', { name: '   ' }))
    expect(response.status).toBe(400)
  })

  it('rejects a body that is not JSON', async () => {
    const response = await createRoute(
      new Request('http://x/api/household', { method: 'POST', body: 'nope' }),
    )
    expect(response.status).toBe(400)
  })

  it('renames a member', async () => {
    const member = await add('Vinny')
    const response = await patchRoute(
      patch(`http://x/api/household/${member.id}`, { name: 'Vincent' }),
      params(member.id),
    )
    expect(response.status).toBe(200)
    const body = (await (await listRoute()).json()) as { name: string }[]
    expect(body[0].name).toBe('Vincent')
  })

  it('rejects a rename to blank, so a lane keeps its label', async () => {
    const member = await add('Vinny')
    const response = await patchRoute(
      patch(`http://x/api/household/${member.id}`, { name: '  ' }),
      params(member.id),
    )
    expect(response.status).toBe(400)
  })

  it('rejects a patch that changes nothing', async () => {
    const member = await add('Vinny')
    const response = await patchRoute(
      patch(`http://x/api/household/${member.id}`, {}),
      params(member.id),
    )
    expect(response.status).toBe(400)
  })

  it('moves a member up the lane order', async () => {
    await add('Vinny')
    const emily = await add('Emily')
    await patchRoute(patch(`http://x/api/household/${emily.id}`, { move: 'up' }), params(emily.id))
    const body = (await (await listRoute()).json()) as { name: string }[]
    expect(body.map((m) => m.name)).toEqual(['Emily', 'Vinny'])
  })

  it('reports the planned-meal count on each member', async () => {
    const vinny = await add('Vinny')
    const item = (await (
      await createItem(
        post('http://x/api/plan/items', {
          weekStart: '2026-11-23',
          name: 'Tacos',
          kind: 'manual',
          source: 'manual',
        }),
      )
    ).json()) as { id: string }
    await createSlot(
      post('http://x/api/plan/slots', {
        itemId: item.id,
        date: '2026-11-23',
        meal: 'dinner',
        memberId: vinny.id,
      }),
    )
    const body = (await (await listRoute()).json()) as { name: string; slotCount: number }[]
    expect(body[0]).toMatchObject({ name: 'Vinny', slotCount: 1 })
  })

  it('deletes a member and their slots', async () => {
    const vinny = await add('Vinny')
    const item = (await (
      await createItem(
        post('http://x/api/plan/items', {
          weekStart: '2026-11-23',
          name: 'Tacos',
          kind: 'manual',
          source: 'manual',
        }),
      )
    ).json()) as { id: string }
    await createSlot(
      post('http://x/api/plan/slots', {
        itemId: item.id,
        date: '2026-11-23',
        meal: 'dinner',
        memberId: vinny.id,
      }),
    )

    const response = await deleteRoute(del(`http://x/api/household/${vinny.id}`), params(vinny.id))
    expect(response.status).toBe(200)
    expect(await db.planSlot.count()).toBe(0)
    // The food stays on the list; only the person and their lane go.
    expect(await db.planItem.count()).toBe(1)
  })

  it('reorders a member to an arbitrary position', async () => {
    const a = await add('A')
    await add('B')
    await add('C')
    const response = await patchRoute(
      patch(`http://x/api/household/${a.id}`, { toIndex: 2 }),
      params(a.id),
    )
    expect(response.status).toBe(200)
    const body = (await (await listRoute()).json()) as { name: string }[]
    expect(body.map((m) => m.name)).toEqual(['B', 'C', 'A'])
  })

  it('rejects a negative drop position', async () => {
    const member = await add('A')
    const response = await patchRoute(
      patch(`http://x/api/household/${member.id}`, { toIndex: -1 }),
      params(member.id),
    )
    expect(response.status).toBe(400)
  })

  it('treats deleting someone already gone as done', async () => {
    const response = await deleteRoute(del('http://x/api/household/nope'), params('nope'))
    expect(response.status).toBe(200)
  })
})

describe('plan servings and lanes', () => {
  let createItem: typeof import('@/app/api/plan/items/route').POST
  let patchItem: typeof import('@/app/api/plan/items/[id]/route').PATCH
  let createSlot: typeof import('@/app/api/plan/slots/route').POST
  let moveSlotRoute: typeof import('@/app/api/plan/slots/[id]/route').PATCH
  let db: typeof import('@/lib/db/client').db

  beforeAll(async () => {
    ;({ POST: createItem } = await import('@/app/api/plan/items/route'))
    ;({ PATCH: patchItem } = await import('@/app/api/plan/items/[id]/route'))
    ;({ POST: createSlot } = await import('@/app/api/plan/slots/route'))
    ;({ PATCH: moveSlotRoute } = await import('@/app/api/plan/slots/[id]/route'))
    ;({ db } = await import('@/lib/db/client'))
  })

  beforeEach(async () => {
    await db.planSlot.deleteMany()
    await db.planItem.deleteMany()
    await db.householdMember.deleteMany()
  })

  function params(id: string) {
    return { params: Promise.resolve({ id }) }
  }

  async function addItem(servings?: number | null): Promise<{ id: string }> {
    const response = await createItem(
      post('http://x/api/plan/items', {
        weekStart: '2026-11-23',
        name: 'Fusilli',
        kind: 'manual',
        source: 'manual',
        ...(servings === undefined ? {} : { servings }),
      }),
    )
    return (await response.json()) as { id: string }
  }

  it('stores servings given at creation', async () => {
    const item = await addItem(2)
    expect((await db.planItem.findUnique({ where: { id: item.id } }))?.servings).toBe(2)
  })

  it('leaves servings unset when none is given', async () => {
    const item = await addItem()
    expect((await db.planItem.findUnique({ where: { id: item.id } }))?.servings).toBeNull()
  })

  it('changes servings without touching anything else', async () => {
    const item = await addItem(2)
    const response = await patchItem(
      patch(`http://x/api/plan/items/${item.id}`, { servings: 4 }),
      params(item.id),
    )
    expect(response.status).toBe(200)
    expect((await response.json()).servings).toBe(4)
  })

  it('clears servings back to untracked', async () => {
    const item = await addItem(2)
    const response = await patchItem(
      patch(`http://x/api/plan/items/${item.id}`, { servings: null }),
      params(item.id),
    )
    expect((await response.json()).servings).toBeNull()
  })

  it('rejects a servings count of zero', async () => {
    const item = await addItem(2)
    const response = await patchItem(
      patch(`http://x/api/plan/items/${item.id}`, { servings: 0 }),
      params(item.id),
    )
    expect(response.status).toBe(400)
  })

  it('404s on servings for an item that is gone', async () => {
    const response = await patchItem(
      patch('http://x/api/plan/items/nope', { servings: 1 }),
      params('nope'),
    )
    expect(response.status).toBe(404)
  })

  it('assigns a slot to a member', async () => {
    const member = await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    const item = await addItem(1)
    const response = await createSlot(
      post('http://x/api/plan/slots', {
        itemId: item.id,
        date: '2026-11-23',
        meal: 'dinner',
        memberId: member.id,
      }),
    )
    expect(response.status).toBe(201)
    expect((await response.json()).memberId).toBe(member.id)
  })

  it('assigns to nobody when no member is given', async () => {
    const item = await addItem(1)
    const response = await createSlot(
      post('http://x/api/plan/slots', {
        itemId: item.id,
        date: '2026-11-23',
        meal: 'dinner',
      }),
    )
    expect((await response.json()).memberId).toBeNull()
  })

  it('rejects a member who does not exist', async () => {
    const item = await addItem(1)
    const response = await createSlot(
      post('http://x/api/plan/slots', {
        itemId: item.id,
        date: '2026-11-23',
        meal: 'dinner',
        memberId: 'nobody',
      }),
    )
    expect(response.status).toBe(400)
    expect(await db.planSlot.count()).toBe(0)
  })

  it('moves a card between lanes', async () => {
    const vinny = await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    const emily = await db.householdMember.create({ data: { name: 'Emily', sortOrder: 1 } })
    const item = await addItem(2)
    const slot = (await (
      await createSlot(
        post('http://x/api/plan/slots', {
          itemId: item.id,
          date: '2026-11-23',
          meal: 'dinner',
          memberId: vinny.id,
        }),
      )
    ).json()) as { id: string }

    const response = await moveSlotRoute(
      patch(`http://x/api/plan/slots/${slot.id}`, {
        date: '2026-11-23',
        meal: 'dinner',
        memberId: emily.id,
      }),
      params(slot.id),
    )
    expect((await response.json()).memberId).toBe(emily.id)
  })

  it('fills every lane of a meal in one request', async () => {
    const { POST: fillRoute } = await import('@/app/api/plan/slots/fill/route')
    await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    await db.householdMember.create({ data: { name: 'Emily', sortOrder: 1 } })
    const item = await addItem(2)

    const response = await fillRoute(
      post('http://x/api/plan/slots/fill', {
        itemId: item.id,
        date: '2026-11-23',
        meal: 'dinner',
      }),
    )
    expect(response.status).toBe(201)
    expect((await response.json()).filled).toBe(2)
    expect(await db.planSlot.count()).toBe(2)
  })

  it('filling twice adds nothing the second time', async () => {
    const { POST: fillRoute } = await import('@/app/api/plan/slots/fill/route')
    await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    const item = await addItem(1)
    const body = { itemId: item.id, date: '2026-11-23', meal: 'dinner' }
    await fillRoute(post('http://x/api/plan/slots/fill', body))
    const second = await fillRoute(post('http://x/api/plan/slots/fill', body))
    expect((await second.json()).filled).toBe(0)
    expect(await db.planSlot.count()).toBe(1)
  })

  it('rejects a fill for an item that is gone', async () => {
    const { POST: fillRoute } = await import('@/app/api/plan/slots/fill/route')
    const response = await fillRoute(
      post('http://x/api/plan/slots/fill', {
        itemId: 'nope',
        date: '2026-11-23',
        meal: 'dinner',
      }),
    )
    expect(response.status).toBe(400)
  })

  it('rejects a fill for a meal outside the set', async () => {
    const { POST: fillRoute } = await import('@/app/api/plan/slots/fill/route')
    const item = await addItem(1)
    const response = await fillRoute(
      post('http://x/api/plan/slots/fill', {
        itemId: item.id,
        date: '2026-11-23',
        meal: 'brunch',
      }),
    )
    expect(response.status).toBe(400)
  })

  it('rejects a move to a member who does not exist', async () => {
    const item = await addItem(1)
    const slot = (await (
      await createSlot(
        post('http://x/api/plan/slots', {
          itemId: item.id,
          date: '2026-11-23',
          meal: 'dinner',
        }),
      )
    ).json()) as { id: string }

    const response = await moveSlotRoute(
      patch(`http://x/api/plan/slots/${slot.id}`, {
        date: '2026-11-23',
        meal: 'dinner',
        memberId: 'nobody',
      }),
      params(slot.id),
    )
    expect(response.status).toBe(400)
  })
})
