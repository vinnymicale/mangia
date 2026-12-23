import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
import { isHiddenDepartment } from '@/lib/flyer/flyer-shared'
import type * as PageModule from './flyerPage'
import type * as ListModule from './shoppingList'
import type { db as Db } from './client'

let cleanup: () => void
let db: typeof Db
let page: typeof PageModule
let list: typeof ListModule
let recipeId: string

beforeAll(async () => {
  const testDb = createTestDatabase()
  process.env.DATABASE_URL = testDb.url
  cleanup = testDb.cleanup
  page = await import('./flyerPage')
  list = await import('./shoppingList')
  ;({ db } = await import('./client'))
})
afterAll(() => cleanup())

beforeEach(async () => {
  await db.flyer.deleteMany()
  await db.shoppingList.deleteMany()
  await db.recipe.deleteMany()
  await db.ingredient.deleteMany()
  const { createRecipe } = await import('./recipes')
  recipeId = await createRecipe({
    title: 'Pork and beets', instructions: '', tags: [],
    // Twice over, as for a pan and a sauce.
    ingredients: ['pork tenderloin', 'pork tenderloin', 'pickled beets'].map((ingredient) => ({
      quantity: 1, unit: null, ingredient, note: null, rawText: ingredient, confidence: 'high' as const,
    })),
  })
  const { saveFlyer } = await import('./flyer')
  await saveFlyer({
    title: 'Weekly Flyer', skipped: 0,
    startsOn: new Date('2026-12-13T00:00:00Z'), endsOn: new Date('2026-12-26T00:00:00Z'),
    items: [
      ['Pork Tenderloin', 'Meat'], ['Paper Towels', 'Grocery'],
      ['Pickled Beets', 'Delicatessen'], ['Macarons', 'Bakery'],
    ].map(([name, department], i) => ({
      externalId: String(i), name, description: null, department,
      priceText: '$2.99', savingsText: null, price: null, url: null,
    })),
  })
})

const load = async () => (await page.getFlyerPage())!

describe('getFlyerPage', () => {
  it('lists deals with their recipes, each recipe once', async () => {
    const { deals } = await load()
    expect(deals.map((deal) => [deal.ingredient, deal.recipes.map((recipe) => recipe.title)])).toEqual([
      ['pickled beets', ['Pork and beets']],
      ['pork tenderloin', ['Pork and beets']],
    ])
  })

  it('leaves out hidden departments, except as deals', async () => {
    const { products, deals } = await load()
    expect(products.map((product) => product.name)).toEqual(['Paper Towels', 'Pork Tenderloin'])
    expect(deals.some((deal) => deal.ingredient === 'pickled beets')).toBe(true)
  })

  it('knows what is on the list, until it is checked', async () => {
    const line = await list.addManualItem({ name: 'Paper Towels' })
    await list.addRecipeToList(recipeId)
    let view = await load()
    expect(view.products.map((product) => product.onList)).toEqual([true, true])
    expect(view.deals.map((deal) => deal.onList)).toEqual([true, true])
    expect(view.recipesListed).toEqual({ [recipeId]: 1 })

    await list.toggleItemChecked(line.id, true)
    view = await load()
    expect(view.products[0].onList).toBe(false)
  })

  it('knows a product by the ingredient its name is an alias of', async () => {
    const { linkAlias } = await import('./ingredients')
    await linkAlias('Paper Towels', 'kitchen roll')
    await list.addManualItem({ name: 'Paper Towels' })
    expect((await load()).products[0].onList).toBe(true)
  })

  it('prices a line added from the flyer by its name', async () => {
    const current = await list.listCurrentSales(new Date(2026, 11, 20))
    expect(current?.products.get('paper towels')?.priceText).toBe('$2.99')
  })
})

it('hides departments however the store punctuates them', () => {
  const hidden = ['Beer & Wine', 'Beer and Wine', "Market's Café", 'Market’s Kitchen', 'Sushi']
  expect(hidden.every(isHiddenDepartment)).toBe(true)
  expect(['Grocery', 'Dairy & Frozen Foods', null].some(isHiddenDepartment)).toBe(false)
})
