import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
import type * as ListModule from './shoppingList'
import type * as FlyerModule from './flyer'
import type * as PlanModule from './plan'
import type * as RecipesModule from './recipes'
import type { ExistingLine, MergedItem } from './shoppingList'
import type { db as Db } from './client'

let cleanup: () => void
let db: typeof Db
let lists: typeof ListModule
let flyers: typeof FlyerModule
let plan: typeof PlanModule
let recipes: typeof RecipesModule

beforeAll(async () => {
  const testDb = createTestDatabase()
  process.env.DATABASE_URL = testDb.url
  cleanup = testDb.cleanup
  lists = await import('./shoppingList')
  flyers = await import('./flyer')
  plan = await import('./plan')
  recipes = await import('./recipes')
  ;({ db } = await import('./client'))
})
afterAll(() => cleanup())

describe('planListUpdate', () => {
  const line = (over: Partial<ExistingLine> = {}): ExistingLine => ({
    id: 'a', ingredientId: 'kale', quantity: 1, unit: 'cup', checked: true,
    changeNote: null, generated: true, ...over,
  })
  const item = (quantity: number | null, unit: string | null, ingredientId = 'kale'): MergedItem => ({
    ingredientId, name: ingredientId, category: null, quantity, unit, sourceRecipeIds: [], rawTexts: [],
  })
  const only = (existing: ExistingLine, merged: MergedItem) => {
    const { update } = lists.planListUpdate([existing], [merged])
    expect(update).toHaveLength(1)
    return [update[0].checked, update[0].changeNote]
  }

  it.each([
    ['the same amount', 1, 'cup', true, null],
    ['the same amount in another unit', 16, 'tablespoon', true, null],
    ['less', 0.5, 'cup', true, null],
    ['more', 2, 'cup', false, 'More needed: you had 1 cup'],
    ['more in another unit', 20, 'tablespoon', false, 'More needed: you had 1 cup'],
  ])('a checked line, now %s', (_name, quantity, unit, checked, note) => {
    expect(only(line(), item(quantity, unit))).toEqual([checked, note])
  })

  it('unchecks a line that had no amount and now has one', () => {
    expect(only(line({ quantity: null, unit: null }), item(2, null))).toEqual([false, 'More needed'])
  })

  it('keeps the note until the line is checked, and drops it when less is needed', () => {
    const noted = line({ checked: false, quantity: 2, changeNote: 'More needed: you had 1 cup' })
    expect(only(noted, item(2, 'cup'))[1]).toBe('More needed: you had 1 cup')
    expect(only(noted, item(1, 'cup'))[1]).toBeNull()
  })

  it('treats units that do not add up as different lines', () => {
    const result = lists.planListUpdate([line({ checked: false })], [item(500, 'gram')])
    expect(result.create).toHaveLength(1)
    expect(result.remove).toEqual(['a'])
  })

  it('removes only unchecked lines nothing needs, and never a typed one', () => {
    const result = lists.planListUpdate(
      [line({ id: 'bought' }), line({ id: 'unbought', ingredientId: 'corn', checked: false }),
        line({ id: 'typed', ingredientId: 'rice', checked: false, generated: false })],
      [],
    )
    expect(result).toEqual({ create: [], update: [], remove: ['unbought'], orphaned: ['bought'] })
  })
})

describe('syncWeekList', () => {
  const WEEK = new Date('2026-12-21T00:00:00Z')
  const NOW = new Date(2026, 11, 22, 12)
  const LATER = new Date(2026, 11, 30, 12)

  const recipe = (title: string, rows: [string, number, string | null][]) =>
    recipes.createRecipe({
      title, instructions: '',
      ingredients: rows.map(([ingredient, quantity, unit]) => ({
        quantity, unit, ingredient, note: null, rawText: `${quantity} ${ingredient}`, confidence: 'high' as const,
      })),
    })
  const pick = (name: string, recipeId: string) =>
    plan.createPlanItem({ weekStart: WEEK, name, kind: 'dinner', source: 'manual', recipeId })
  const read = async (id: string) =>
    (await lists.getShoppingList(id))!.items.map((i) =>
      [i.ingredient?.name ?? i.manualText, i.quantity, i.checked ? 'x' : '-', i.saleNote].join(' | '))
  const find = async (id: string, name: string) =>
    (await lists.getShoppingList(id))!.items.find((i) => (i.ingredient?.name ?? i.manualText) === name)!

  beforeEach(async () => {
    await db.shoppingList.deleteMany()
    await db.planItem.deleteMany()
    await db.recipe.deleteMany()
    await db.flyer.deleteMany()
    await flyers.saveFlyer({
      title: 'Weekly Flyer', skipped: 0,
      startsOn: new Date('2026-12-13T00:00:00Z'), endsOn: new Date('2026-12-26T00:00:00Z'),
      items: [{
        externalId: '1', name: 'Pork Tenderloin', description: null, department: null,
        priceText: '$2.99', savingsText: null, price: null,
      }],
    })
  })

  it('makes nothing for a week with no recipes', async () => {
    expect(await lists.syncWeekList(WEEK, NOW)).toBeNull()
    expect(await lists.getWeekListId(WEEK)).toBeNull()
  })

  it('has one list per week, and leaves unlinked lists alone', async () => {
    const id = await recipe('A', [['pork tenderloin', 1, 'pound']])
    await pick('A', id)
    await lists.generateShoppingList([id])
    await lists.generateShoppingList([id])
    const first = await lists.syncWeekList(WEEK, NOW)
    expect(await lists.syncWeekList(WEEK, NOW)).toBe(first)
    expect(await lists.getWeekListId(WEEK)).toBe(first)
    expect(await db.shoppingList.count()).toBe(3)
  })

  it('counts a recipe planned twice twice', async () => {
    const id = await recipe('A', [['rice', 2, 'cup']])
    await pick('A', id)
    await pick('A', id)
    expect(await read((await lists.syncWeekList(WEEK, NOW))!)).toEqual(['rice | 4 | - | '])
  })

  it('keeps checks and typed lines when a recipe is added, and marks sales', async () => {
    await pick('A', await recipe('A', [['pork tenderloin', 1, 'pound'], ['kale', 1, 'cup']]))
    const list = (await lists.syncWeekList(WEEK, NOW))!
    await lists.addManualItem(list, { name: 'Foil' })
    for (const name of ['pork tenderloin', 'kale']) {
      await lists.toggleItemChecked((await find(list, name)).id, true)
    }
    await pick('B', await recipe('B', [['kale', 2, 'cup'], ['corn', 1, null]]))
    await lists.syncWeekList(WEEK, NOW)

    expect((await read(list)).sort()).toEqual([
      'Foil |  | - | ', 'corn | 1 | - | ', 'kale | 3 | - | ', 'pork tenderloin | 1 | x | $2.99',
    ])
    const kale = await find(list, 'kale')
    expect(kale.changeNote).toBe('More needed: you had 1 cup')
    expect(kale.sources).toHaveLength(2)
    await lists.toggleItemChecked(kale.id, true)
    expect((await find(list, 'kale')).changeNote).toBeNull()
  })

  it('does not lose a line checked while the update is being worked out', async () => {
    const a = await recipe('A', [['kale', 1, 'cup']])
    const b = await recipe('B', [['corn', 1, null]])
    await pick('A', a)
    await pick('B', b)
    const list = (await lists.syncWeekList(WEEK, NOW))!
    await db.planItem.deleteMany({ where: { recipeId: b } })
    // Both are checked after the list has been read and before it is written.
    const transaction = db.$transaction.bind(db)
    const spy = vi.spyOn(db, '$transaction').mockImplementationOnce((async (...args: Parameters<typeof transaction>) => {
      await db.shoppingListItem.updateMany({ where: { listId: list }, data: { checked: true } })
      return transaction(...args)
    }) as typeof db.$transaction)
    await lists.syncWeekList(WEEK, NOW)
    spy.mockRestore()
    expect((await read(list)).sort()).toEqual(['corn | 1 | x | ', 'kale | 1 | x | '])
  })

  it('still knows its own lines after their recipe is deleted', async () => {
    const id = await recipe('A', [['kale', 1, 'cup']])
    await pick('A', id)
    const list = (await lists.syncWeekList(WEEK, NOW))!
    await db.planItem.deleteMany()
    await db.recipe.delete({ where: { id } })
    await lists.syncWeekList(WEEK, NOW)
    expect(await read(list)).toEqual([])
  })

  it('keeps a sale on the list after its flyer ends, and after it is deleted', async () => {
    await pick('A', await recipe('A', [['pork tenderloin', 1, 'pound']]))
    const list = (await lists.syncWeekList(WEEK, NOW))!
    await lists.syncWeekList(WEEK, LATER)
    expect((await find(list, 'pork tenderloin')).saleNote).toBe('$2.99')
    await db.flyer.deleteMany()
    const line = await find(list, 'pork tenderloin')
    expect([line.saleNote, line.flyerItemId]).toEqual(['$2.99', null])
  })
})
