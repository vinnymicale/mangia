import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
import type { ParsedFlyer } from '@/lib/flyer/parse'
import type { LlmProvider } from '@/lib/llm'
import type * as FlyerModule from './flyer'
import type * as MatchModule from './flyerMatch'
import type * as JudgeModule from '@/lib/flyer/judge'
import type { db as Db } from './client'

const services = vi.hoisted(() => ({ provider: null as LlmProvider | null }))
vi.mock('@/lib/nutrition/services', () => ({ nutritionServices: async () => services }))

let cleanup: () => void
let db: typeof Db
let flyers: typeof FlyerModule
let matches: typeof MatchModule
let judge: typeof JudgeModule

beforeAll(async () => {
  const testDb = createTestDatabase()
  process.env.DATABASE_URL = testDb.url
  cleanup = testDb.cleanup
  flyers = await import('./flyer')
  matches = await import('./flyerMatch')
  judge = await import('@/lib/flyer/judge')
  ;({ db } = await import('./client'))
})

const FLYER: ParsedFlyer = {
  title: 'Weekly Flyer',
  startsOn: new Date('2026-12-13T00:00:00Z'),
  endsOn: new Date('2026-12-26T00:00:00Z'),
  skipped: 0,
  items: ['Snow White Cauliflower', 'Boneless Fresh Pork Tenderloins', 'Paper Towels'].map((name, i) => ({
    externalId: String(i + 1), name, description: null, department: null,
    priceText: '2.99', savingsText: null, price: null, url: null,
  })),
}

beforeEach(async () => {
  services.provider = null
  await db.flyer.deleteMany()
  await db.recipe.deleteMany()
  await db.ingredient.deleteMany()
  const { createRecipe } = await import('./recipes')
  await createRecipe({
    title: 'Sheet pan pork', instructions: '', tags: [],
    ingredients: ['pork tenderloin', 'cauliflower florets'].map((ingredient) => ({
      quantity: 1, unit: null, ingredient, note: null, rawText: ingredient, confidence: 'high' as const,
    })),
  })
  // On nothing's ingredient list, so never worth asking about.
  await db.ingredient.create({ data: { name: 'paper towels' } })
  await flyers.saveFlyer(FLYER)
})
afterAll(() => cleanup())

async function pairings() {
  const list = await matches.listFlyerPairings((await flyers.getLatestFlyer())!)
  return list.map((p) => [p.ingredient, p.item.externalId, p.verdict, p.decidedBy].join(' | '))
}
const cauliflower = async () => ({
  externalId: '1',
  ingredientId: (await db.ingredient.findUniqueOrThrow({ where: { name: 'cauliflower florets' } })).id,
})

const model = (judgeFlyerPairs: LlmProvider['judgeFlyerPairs']) => {
  services.provider = { judgeFlyerPairs } as LlmProvider
}

describe('listFlyerPairings', () => {
  it('sets recipe ingredients against the flyer', async () => {
    expect(await pairings()).toEqual([
      'cauliflower florets | 1 | maybe | rules',
      'pork tenderloin | 2 | yes | rules',
    ])
  })

  it('takes a saved answer over the rules, and keeps it when the flyer is loaded again', async () => {
    await matches.saveCookVerdict(await cauliflower(), 'yes', 'market-basket')
    await flyers.saveFlyer(FLYER)
    expect(await pairings()).toContain('cauliflower florets | 1 | yes | cook')

    // And in a later flyer with the same product in it.
    await db.flyer.deleteMany()
    await flyers.saveFlyer({ ...FLYER, startsOn: new Date('2026-12-27T00:00:00Z'), endsOn: new Date('2027-01-02T00:00:00Z') })
    expect(await pairings()).toContain('cauliflower florets | 1 | yes | cook')
  })

  it('goes back to the rules once an answer is cleared', async () => {
    await matches.saveCookVerdict(await cauliflower(), 'no', 'market-basket')
    expect(await pairings()).toContain('cauliflower florets | 1 | no | cook')
    await matches.clearVerdict(await cauliflower(), 'market-basket')
    expect(await pairings()).toContain('cauliflower florets | 1 | maybe | rules')
  })

  it('refuses an answer about an ingredient that is gone', async () => {
    expect(await matches.saveCookVerdict({ externalId: '1', ingredientId: 'nope' }, 'yes', 'market-basket')).toBe(false)
  })
})

describe('judgeMaybes', () => {
  it('asks about the maybes only, in one call', async () => {
    const ask = vi.fn(async () => [true])
    model(ask)
    expect(await judge.judgeMaybes()).toBe(1)
    expect(ask).toHaveBeenCalledExactlyOnceWith([
      { ingredient: 'cauliflower florets', product: 'Snow White Cauliflower', description: null },
    ])
    expect(await pairings()).toContain('cauliflower florets | 1 | yes | ai')
  })

  it('leaves the question open when the model is unsure, fails, or is not there', async () => {
    model(async () => [null])
    expect(await judge.judgeMaybes()).toBe(0)
    model(async () => { throw new Error('boom') })
    expect(await judge.judgeMaybes()).toBe(0)
    services.provider = null
    expect(await judge.judgeMaybes()).toBe(0)
    expect(await pairings()).toContain('cauliflower florets | 1 | maybe | rules')
  })

  it('never replaces an answer the cook gave meanwhile', async () => {
    model(async () => {
      await matches.saveCookVerdict(await cauliflower(), 'no', 'market-basket')
      return [true]
    })
    await judge.judgeMaybes()
    expect(await pairings()).toContain('cauliflower florets | 1 | no | cook')
  })
})

describe('backup', () => {
  it('carries saved answers, and restoring does not overwrite newer ones', async () => {
    const { exportAll, importRecipeDocument } = await import('./transfer')
    await matches.saveCookVerdict(await cauliflower(), 'yes', 'market-basket')
    const doc = JSON.parse(JSON.stringify(await exportAll()))
    expect(doc.flyerMatches).toEqual([{
      store: 'market-basket', externalId: '1', ingredient: 'cauliflower florets', verdict: 'yes', decidedBy: 'cook',
    }])
    expect(JSON.stringify(doc)).not.toContain('Paper Towels')

    await db.flyerMatch.deleteMany()
    await importRecipeDocument({ ...doc, recipes: [], flyerMatches: [...doc.flyerMatches, { nope: 1 }] })
    expect(await pairings()).toContain('cauliflower florets | 1 | yes | cook')

    await matches.saveCookVerdict(await cauliflower(), 'no', 'market-basket')
    await importRecipeDocument({ ...doc, recipes: [] })
    expect(await pairings()).toContain('cauliflower florets | 1 | no | cook')
  })
})
