import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
import type * as SuggestModule from './suggest'
import type { db as Db } from './client'

let cleanup: () => void
let db: typeof Db
let getShopSuggestions: typeof SuggestModule.getShopSuggestions

beforeAll(async () => {
  const testDb = createTestDatabase()
  process.env.DATABASE_URL = testDb.url
  cleanup = testDb.cleanup
  ;({ getShopSuggestions } = await import('./suggest'))
  ;({ db } = await import('./client'))
})
beforeEach(async () => {
  await db.flyer.deleteMany()
  await db.planItem.deleteMany()
  await db.recipe.deleteMany()
  await db.setting.deleteMany()
})
afterAll(() => cleanup())

const WEEK = new Date('2026-12-21T00:00:00Z')
const NOW = new Date('2026-12-22T15:00:00Z')

async function recipe(title: string, ingredient: string, tags: string[] = []) {
  const { createRecipe } = await import('./recipes')
  return createRecipe({
    title, instructions: '', tags,
    ingredients: [{ quantity: 1, unit: 'pound', ingredient, note: null, rawText: ingredient, confidence: 'high' }],
  })
}
async function flyer(endsOn: string) {
  const { saveFlyer } = await import('./flyer')
  await saveFlyer({
    title: 'Weekly Flyer', startsOn: new Date('2026-12-13T00:00:00Z'), endsOn: new Date(`${endsOn}T00:00:00Z`), skipped: 0,
    items: [{
      externalId: '1', name: 'Fresh Pork Tenderloins', description: null, department: null, priceText: '2.69 lb.',
      savingsText: '60¢ lb.', price: { unit: 'pound', salePrice: 2.69, regularPrice: 3.29, percentOff: 18 }, url: null,
    }],
  })
}
const plan = (name: string, weekStart: string) =>
  db.planItem.create({ data: { name, weekStart: new Date(`${weekStart}T00:00:00Z`), kind: 'manual', source: 'manual' } })

describe('getShopSuggestions', () => {
  it('leads with what is on sale', async () => {
    await recipe('Apple salad', 'apple')
    await recipe('Pork roast', 'pork tenderloin')
    await flyer('2026-12-26')
    const result = await getShopSuggestions(WEEK, NOW)
    expect(result.flyer?.status).toBe('current')
    expect(result.suggestions.map((s) => s.title)).toEqual(['Pork roast', 'Apple salad'])
    expect(result.suggestions[0].reasons[0]).toBe('Pork tenderloin $2.69/lb, 18% off')
  })

  it('does not rank on an expired flyer, or need one', async () => {
    await recipe('Apple salad', 'apple')
    await recipe('Pork roast', 'pork tenderloin')
    expect((await getShopSuggestions(WEEK, NOW)).flyer).toBeNull()
    await flyer('2026-12-19')
    const result = await getShopSuggestions(WEEK, NOW)
    expect(result.flyer?.status).toBe('expired')
    expect(result.suggestions.map((s) => s.title)).toEqual(['Apple salad', 'Pork roast'])
  })

  it('knows a typed plan entry by its title', async () => {
    await recipe('Apple salad', 'apple')
    await recipe('Beet salad', 'beet')
    await recipe('Corn salad', 'corn')
    await plan('apple  Salad', '2026-12-21')
    await plan('Beet salad', '2026-12-14')
    const result = await getShopSuggestions(WEEK, NOW)
    // The apple one is already in this week, and the beet one was last week.
    expect(result.suggestions.map((s) => s.title)).toEqual(['Corn salad', 'Beet salad'])
    expect(result.suggestions[1].reasons).toContain('Planned 8 days earlier')
  })

  it('suggests every recipe when the diet settings are blank', async () => {
    const { applySettings } = await import('@/lib/config')
    await applySettings({ 'diet.required': null, 'diet.avoid': null, 'diet.prefer': null })
    await recipe('Tagged', 'apple', ['dairy-free'])
    await recipe('Untagged', 'coconut milk')
    const result = await getShopSuggestions(WEEK, NOW)
    expect(result.suggestions.map((s) => s.title)).toEqual(['Tagged', 'Untagged'])
    expect(result.hidden).toEqual([])
  })

  it('applies the diet settings', async () => {
    const { applySettings } = await import('@/lib/config')
    await applySettings({ 'diet.required': 'Dairy-Free', 'diet.avoid': 'coconut' })
    await recipe('Fine', 'apple', ['dairy-free'])
    await recipe('Creamy', 'apple')
    await recipe('Curry', 'coconut milk', ['dairy-free'])
    const result = await getShopSuggestions(WEEK, NOW)
    expect(result.suggestions.map((s) => s.title)).toEqual(['Fine'])
    expect(result.hidden.map((h) => h.reason)).toEqual(['Not tagged dairy-free', 'Contains coconut milk'])
    // Hidden from suggestions only.
    expect(result.library).toHaveLength(3)
  })
})
