import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
import type { ParsedIngredient } from '@/lib/parsing/types'
import type { mergeIngredients as MergeIngredients } from './shoppingList'

let cleanup: () => void
// Importing './shoppingList' at module scope would pull in the `db` singleton,
// which binds DATABASE_URL at construction — before beforeAll can point it at
// the throwaway database. Every other db test dodges this with a dynamic
// import; mergeIngredients is pure, so it just needs to load after the env is set.
let mergeIngredients: typeof MergeIngredients

function ing(
  name: string,
  quantity: number | null,
  unit: string | null,
): ParsedIngredient {
  return {
    quantity, unit, ingredient: name, note: null,
    rawText: `${quantity ?? ''} ${unit ?? ''} ${name}`.trim(),
    confidence: 'high',
  }
}

beforeAll(() => {
  const testDb = createTestDatabase()
  process.env.DATABASE_URL = testDb.url
  cleanup = testDb.cleanup
})

beforeAll(async () => {
  ;({ mergeIngredients } = await import('./shoppingList'))
})

afterAll(() => cleanup())

describe('mergeIngredients', () => {
  const row = (
    ingredientId: string,
    name: string,
    quantity: number | null,
    unit: string | null,
    recipeId: string,
  ) => ({
    ingredientId,
    name,
    category: null,
    quantity,
    unit,
    recipeId,
    rawText: `${quantity ?? ''} ${unit ?? ''} ${name}`.trim(),
  })

  it('sums identical units', () => {
    const merged = mergeIngredients([
      row('i1', 'flour', 2, 'cup', 'r1'),
      row('i1', 'flour', 1, 'cup', 'r2'),
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0].quantity).toBe(3)
    expect(merged[0].unit).toBe('cup')
  })

  it('converts within a compatibility group', () => {
    const merged = mergeIngredients([
      row('i1', 'milk', 1, 'cup', 'r1'),
      row('i1', 'milk', 4, 'tablespoon', 'r2'),
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0].unit).toBe('cup')
    expect(merged[0].quantity).toBeCloseTo(1.25, 5)
  })

  it('keeps incompatible units on separate lines', () => {
    const merged = mergeIngredients([
      row('i1', 'flour', 2, 'cup', 'r1'),
      row('i1', 'flour', 500, 'gram', 'r2'),
    ])
    expect(merged).toHaveLength(2)
  })

  it('keeps unitless entries separate from measured ones', () => {
    const merged = mergeIngredients([
      row('i1', 'onion', 2, null, 'r1'),
      row('i1', 'onion', 1, 'cup', 'r2'),
    ])
    expect(merged).toHaveLength(2)
  })

  it('sums unitless counts together', () => {
    const merged = mergeIngredients([
      row('i1', 'egg', 2, null, 'r1'),
      row('i1', 'egg', 3, null, 'r2'),
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0].quantity).toBe(5)
  })

  it('keeps unrecognized units apart instead of summing them', () => {
    // normalizeUnit returns null for any token it does not know, which used to
    // drop these into the same bucket as genuinely unitless rows -- summing
    // "2 sploops" and "3 blorps" into a bare 5.
    const merged = mergeIngredients([
      row('i1', 'salt', 2, 'sploops', 'r1'),
      row('i1', 'salt', 3, 'blorps', 'r2'),
    ])
    expect(merged).toHaveLength(2)
    expect(merged[0].unit).toBe('sploops')
    expect(merged[1].unit).toBe('blorps')
  })

  it('does not merge an unrecognized unit with a unitless row', () => {
    const merged = mergeIngredients([
      row('i1', 'salt', 2, 'sploops', 'r1'),
      row('i1', 'salt', 3, null, 'r2'),
    ])
    expect(merged).toHaveLength(2)
  })

  it('still sums two rows sharing the same unrecognized unit', () => {
    const merged = mergeIngredients([
      row('i1', 'salt', 2, 'sploops', 'r1'),
      row('i1', 'salt', 3, 'Sploops', 'r2'),
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0].quantity).toBe(5)
  })

  it('leaves quantity null when every source is null', () => {
    const merged = mergeIngredients([
      row('i1', 'salt', null, null, 'r1'),
      row('i1', 'salt', null, null, 'r2'),
    ])
    expect(merged[0].quantity).toBeNull()
  })

  it('does not treat a null quantity as zero', () => {
    const merged = mergeIngredients([
      row('i1', 'olive oil', 2, 'tablespoon', 'r1'),
      row('i1', 'olive oil', null, 'tablespoon', 'r2'),
    ])
    expect(merged[0].quantity).toBe(2)
    expect(merged[0].rawTexts).toHaveLength(2)
  })

  it('keeps different ingredients apart', () => {
    const merged = mergeIngredients([
      row('i1', 'flour', 1, 'cup', 'r1'),
      row('i2', 'sugar', 1, 'cup', 'r1'),
    ])
    expect(merged).toHaveLength(2)
  })

  it('records every source recipe', () => {
    const merged = mergeIngredients([
      row('i1', 'flour', 1, 'cup', 'r1'),
      row('i1', 'flour', 1, 'cup', 'r2'),
    ])
    expect(merged[0].sourceRecipeIds.sort()).toEqual(['r1', 'r2'])
  })

  it('deduplicates a repeated source recipe', () => {
    const merged = mergeIngredients([
      row('i1', 'flour', 1, 'cup', 'r1'),
      row('i1', 'flour', 1, 'cup', 'r1'),
    ])
    expect(merged[0].sourceRecipeIds).toEqual(['r1'])
  })
})

describe('the shopping list', () => {
  const load = async () => ({
    ...(await import('./shoppingList')),
    ...(await import('./recipes')),
    ...(await import('./plan')),
    ...(await import('./client')),
  })
  const recipe = async (title: string, ingredients: ParsedIngredient[]) =>
    (await load()).createRecipe({ title, instructions: '', ingredients })
  /** "3 cup kale x" */
  const lines = async () =>
    (await (await load()).getShoppingList()).map((item) =>
      [item.quantity, item.unit, item.ingredient?.name ?? item.manualText, item.checked ? 'x' : null]
        .filter((part) => part !== null)
        .join(' '))
  const check = async (name: string) => {
    const { getShoppingList, toggleItemChecked } = await load()
    const item = (await getShoppingList()).find((i) => (i.ingredient?.name ?? i.manualText) === name && !i.checked)
    await toggleItemChecked(item!.id, true)
  }

  beforeEach(async () => {
    const { db } = await load()
    await db.shoppingList.deleteMany()
    await db.planItem.deleteMany()
    await db.recipe.deleteMany()
    await db.pantryStaple.deleteMany()
    await db.aislePlacement.deleteMany()
  })

  it('keeps everything in the order it was added, typed or not', async () => {
    const { addRecipeToList, addManualItem } = await load()
    await addManualItem({ name: 'Foil' })
    await addRecipeToList(await recipe('A', [ing('rice', 1, 'cup'), ing('egg', 2, null)]))
    await addManualItem({ name: 'Batteries', quantity: 4 })
    await check('rice')
    expect(await lines()).toEqual(['Foil', '1 cup rice x', '2 egg', '4 Batteries'])
  })

  it('adds up what is unbought, in the first unit used', async () => {
    const { addRecipeToList, getShoppingList } = await load()
    await addRecipeToList(await recipe('A', [ing('flour', 2, 'cup'), ing('honey', null, null)]))
    await addRecipeToList(await recipe('B', [ing('flour', 4, 'tablespoon'), ing('honey', null, null)]))
    expect(await lines()).toEqual(['2.25 cup flour', 'honey'])
    expect((await getShoppingList())[0].sources.map((s) => s.recipe.title)).toEqual(['A', 'B'])
  })

  it('leaves a bought line alone and starts a new one', async () => {
    const { addRecipeToList } = await load()
    await addRecipeToList(await recipe('A', [ing('kale', 1, 'cup')]))
    await check('kale')
    await addRecipeToList(await recipe('B', [ing('kale', 2, 'cup')]))
    expect(await lines()).toEqual(['1 cup kale x', '2 cup kale'])
  })

  it('leaves staples off, and says when there is nothing else', async () => {
    const { addRecipeToList } = await load()
    const { addStaple } = await import('./staples')
    await addStaple('salt')
    expect(await addRecipeToList(await recipe('A', [ing('salt', 1, 'teaspoon')]))).toBe('nothing')
    expect(await addRecipeToList(await recipe('B', [ing('salt', 1, 'teaspoon'), ing('leek', 1, null)]))).toBe('added')
    expect(await lines()).toEqual(['1 leek'])
  })

  it('adds a recipe once until it is all bought, then again', async () => {
    const { addRecipeToList, recipesOnList } = await load()
    const id = await recipe('A', [ing('kale', 1, 'cup')])
    expect(await addRecipeToList(id)).toBe('added')
    expect(await addRecipeToList(id)).toBe('already')
    expect([...(await recipesOnList())]).toEqual([[id, 1]])
    await check('kale')
    expect((await recipesOnList()).size).toBe(0)
    expect(await addRecipeToList(id)).toBe('added')
    expect(await addRecipeToList('nope')).toBeNull()
  })

  it('takes only one recipe’s share off, and never a bought or typed line', async () => {
    const { addRecipeToList, addManualItem, removeRecipeFromList } = await load()
    const a = await recipe('A', [ing('flour', 2, 'cup'), ing('dates', 3, null), ing('milk', 1, 'cup')])
    await addRecipeToList(a)
    await addRecipeToList(await recipe('B', [ing('flour', 4, 'tablespoon')]))
    await addManualItem({ name: 'dates' })
    await check('milk')
    await removeRecipeFromList(a)
    expect(await lines()).toEqual(['0.25 cup flour', '1 cup milk x', 'dates'])
  })

  it('makes a recipe more than once, and back again', async () => {
    const { addRecipeToList, setRecipeTimes, recipesOnList, removeRecipeFromList } = await load()
    const a = await recipe('A', [ing('flour', 2, 'cup'), ing('honey', null, null)])
    expect(await setRecipeTimes(a, 2)).toBe(0)
    await addRecipeToList(a)
    await addRecipeToList(await recipe('B', [ing('flour', 4, 'tablespoon')]))
    expect(await setRecipeTimes(a, 3)).toBe(3)
    expect(await lines()).toEqual(['6.25 cup flour', 'honey'])
    expect((await recipesOnList()).get(a)).toBe(3)
    expect(await setRecipeTimes(a, 1)).toBe(1)
    expect(await lines()).toEqual(['2.25 cup flour', 'honey'])
    await setRecipeTimes(a, 2)
    await removeRecipeFromList(a)
    expect(await lines()).toEqual(['0.25 cup flour'])
  })

  it('buys for part of a recipe, and for one and a half', async () => {
    const { addRecipeToList, setRecipeTimes, recipesOnList, removeRecipeFromList } = await load()
    const a = await recipe('A', [ing('flour', 2, 'cup'), ing('honey', null, null)])
    expect(await addRecipeToList(a, 1.5)).toBe('added')
    expect(await lines()).toEqual(['3 cup flour', 'honey'])
    expect((await recipesOnList()).get(a)).toBe(1.5)
    expect(await setRecipeTimes(a, 2)).toBe(2)
    expect(await lines()).toEqual(['4 cup flour', 'honey'])
    expect(await setRecipeTimes(a, 0.5)).toBe(0.5)
    expect(await lines()).toEqual(['1 cup flour', 'honey'])
    // Thirds do not add up exactly, and must not leave a sliver behind.
    await setRecipeTimes(a, 5 / 3)
    await setRecipeTimes(a, 2 / 3)
    await removeRecipeFromList(a)
    expect(await lines()).toEqual([])
  })

  it('counts what is bought when the number changes, and never buys it twice', async () => {
    const { addRecipeToList, setRecipeTimes } = await load()
    const a = await recipe('A', [ing('kale', 1, 'cup'), ing('leek', 1, null)])
    await addRecipeToList(a)
    await check('kale')
    expect(await setRecipeTimes(a, 2)).toBe(2)
    expect(await lines()).toEqual(['1 cup kale x', '2 leek', '1 cup kale'])
    await check('kale')
    // Both lots of kale are in the basket, so down and up again wants no more.
    expect(await setRecipeTimes(a, 1)).toBe(1)
    expect(await lines()).toEqual(['1 cup kale x', '1 leek', '1 cup kale x'])
    expect(await setRecipeTimes(a, 2)).toBe(2)
    expect(await lines()).toEqual(['1 cup kale x', '2 leek', '1 cup kale x'])
  })

  it('moves a line, and adds new ones after it', async () => {
    const { addManualItem, moveItem, getShoppingList } = await load()
    for (const name of ['One', 'Two', 'Three']) await addManualItem({ name })
    const [one, two, three] = await getShoppingList()
    expect(await moveItem(three.id, null, null)).toBe(true)
    expect(await moveItem(one.id, two.id, null)).toBe(true)
    await addManualItem({ name: 'Four' })
    expect(await lines()).toEqual(['Three', 'Two', 'One', 'Four'])
    expect(await moveItem('gone', null, null)).toBe(false)
    expect(await moveItem(one.id, 'gone', null)).toBe(false)
  })

  it('arranges the aisles apart from the order added, and remembers a section', async () => {
    const { addManualItem, moveItem, getShoppingList, aisleOf, listPlacements, clearList } = await load()
    const { groupByAisle, inAisleOrder } = await import('@/lib/list-shared')
    const aisles = async () => {
      const placed = await listPlacements()
      const rows = (await getShoppingList()).map((item) => ({
        name: item.manualText!, category: aisleOf(item, placed), aisleOrder: item.aisleOrder,
      }))
      return groupByAisle(inAisleOrder(rows)).map(([aisle, group]) => [aisle, ...group.map((row) => row.name)])
    }
    for (const name of ['Oat milk', 'Candles', 'Red apples', 'Whole milk']) await addManualItem({ name })
    const [oat, candles, apples, whole] = await getShoppingList()
    await moveItem(whole.id, null, 'Dairy & Eggs')
    await moveItem(candles.id, apples.id, 'Produce')
    expect(await aisles()).toEqual([['Produce', 'Red apples', 'Candles'], ['Dairy & Eggs', 'Whole milk', 'Oat milk']])
    expect(await lines()).toEqual(['Oat milk', 'Candles', 'Red apples', 'Whole milk'])
    // Moving within its own section is not a decision about where it is kept.
    expect([...(await listPlacements())]).toEqual([['candles', 'Produce']])
    await moveItem(oat.id, null, 'Bakery')

    await clearList()
    for (const name of ['Bagels', 'CANDLES', 'Oat milk']) await addManualItem({ name })
    expect(await aisles()).toEqual([['Produce', 'CANDLES'], ['Bakery', 'Bagels', 'Oat milk']])
  })

  it('says so when a line to check has already gone', async () => {
    const { toggleItemChecked } = await load()
    expect(await toggleItemChecked('gone', true)).toBe(false)
  })

  it('clears only what is checked', async () => {
    const { addManualItem, clearCheckedItems } = await load()
    await addManualItem({ name: 'Foil' })
    await addManualItem({ name: 'Twine' })
    await check('Foil')
    expect(await clearCheckedItems()).toBe(1)
    expect(await clearCheckedItems()).toBe(0)
    expect(await lines()).toEqual(['Twine'])
  })

  it('links a typed name to a known ingredient or alias, and invents none', async () => {
    const { addManualItem, db } = await load()
    const { resolveIngredient, linkAlias } = await import('./ingredients')
    await resolveIngredient('coriander')
    await linkAlias('cilantro', 'coriander')
    expect((await addManualItem({ name: 'Cilantro' })).ingredient?.name).toBe('coriander')
    // "batteries" is not food. An Ingredient row for it would leak into pantry
    // matching and the unknown-ingredient prompts forever.
    expect((await addManualItem({ name: 'Batteries' })).manualText).toBe('Batteries')
    expect(await db.ingredient.count({ where: { name: 'batteries' } })).toBe(0)
  })

  it('places lines in the store by name, whatever was saved', async () => {
    const { aisleOf } = await load()
    const known = (name: string, category: string | null) => ({ manualText: null, ingredient: { name, category } })
    expect(aisleOf(known('dried oregano', 'Produce'), new Map())).toBe('Spices')
    expect(aisleOf(known('nduja', 'Meat & Seafood'), new Map())).toBe('Meat & Seafood')
    expect(aisleOf({ manualText: 'Paper Towels', ingredient: null }, new Map())).toBe('Household')
    expect(aisleOf({ manualText: 'Candles', ingredient: null }, new Map())).toBeNull()
  })

  describe('from a week’s plan', () => {
    const WEEK = new Date('2026-12-21T00:00:00Z')
    const NOW = new Date(2026, 11, 22, 12)
    const plan = async (name: string, recipeId: string | null) =>
      (await load()).createPlanItem({ weekStart: WEEK, name, kind: 'recipe', source: 'mangia', recipeId })

    it('buys for the servings planned, and plans for the servings bought', async () => {
      const { db, createPlanItem, setPlanItemServings, addWeekToList, addRecipeToList, planListRecipes } = await load()
      const a = await recipe('A', [ing('kale', 4, 'cup')])
      await db.recipe.update({ where: { id: a }, data: { servings: 4 } })
      const item = await createPlanItem({
        weekStart: WEEK, name: 'A', kind: 'recipe', source: 'mangia', recipeId: a, servings: 4,
      })
      await setPlanItemServings(item.id, 6)
      await addRecipeToList(a)
      // One is on the list already, so only the other half is added.
      expect(await addWeekToList(WEEK, NOW)).toBe(1)
      expect(await lines()).toEqual(['6 cup kale'])
      expect(await planListRecipes(WEEK, [a], NOW)).toBe(0)

      const later = new Date('2026-12-28T00:00:00Z')
      expect(await planListRecipes(later, [a], NOW)).toBe(1)
      expect((await db.planItem.findFirstOrThrow({ where: { weekStart: later } })).servings).toBe(6)
      expect(await planListRecipes(later, [a], NOW)).toBe(0)
      expect(await addWeekToList(later, NOW)).toBe(0)
    })

    it('adds each planned recipe once, even after it is bought and cleared', async () => {
      const { addWeekToList, clearCheckedItems } = await load()
      const a = await recipe('A', [ing('kale', 1, 'cup')])
      await plan('A', a)
      await plan('A', a)
      await plan('Takeout', null)
      expect(await addWeekToList(WEEK, NOW)).toBe(2)
      expect(await lines()).toEqual(['2 cup kale'])
      await check('kale')
      await clearCheckedItems()
      expect(await addWeekToList(WEEK, NOW)).toBe(0)
      // A name typed on the board counts as the recipe it matches.
      await recipe('B', [ing('corn', 1, null)])
      await plan('b', null)
      expect(await addWeekToList(WEEK, NOW)).toBe(1)
      expect(await lines()).toEqual(['1 corn'])
    })

    it('counts a recipe made twice as both times it is planned', async () => {
      const { addRecipeToList, setRecipeTimes, addWeekToList } = await load()
      const a = await recipe('A', [ing('kale', 1, 'cup')])
      await addRecipeToList(a)
      await setRecipeTimes(a, 2)
      await plan('A', a)
      expect(await addWeekToList(WEEK, NOW)).toBe(0)
      await plan('A', a)
      expect(await addWeekToList(WEEK, NOW)).toBe(0)
      await plan('A', a)
      expect(await addWeekToList(WEEK, NOW)).toBe(1)
      expect(await lines()).toEqual(['3 cup kale'])
    })

    it('sends the list’s recipes to a week once, without shopping for them again', async () => {
      const { addRecipeToList, setRecipeTimes, planListRecipes, addWeekToList, listWeekRecipes } = await load()
      const a = await recipe('A', [ing('kale', 1, 'cup')])
      const b = await recipe('B', [ing('corn', 1, null)])
      await addRecipeToList(a)
      await setRecipeTimes(a, 2)
      await addRecipeToList(b)
      // B is on the board by name already, so it is that one rather than another.
      await plan('b', null)
      expect(await planListRecipes(new Date('2026-12-23T00:00:00Z'), [a, b, 'gone'], NOW)).toBe(2)
      expect(await planListRecipes(WEEK, [a, b], NOW)).toBe(0)
      const picks = await listWeekRecipes(WEEK)
      expect(picks.map((pick) => [pick.name, pick.listed])).toEqual([['b', true], ['A', true], ['A', true]])
      expect(await addWeekToList(WEEK, NOW)).toBe(0)
      expect(await lines()).toEqual(['2 cup kale', '1 corn'])
    })

    it('leaves a dish planned more often than it is listed still to shop for', async () => {
      const { addRecipeToList, planListRecipes, listWeekRecipes } = await load()
      const a = await recipe('A', [ing('kale', 1, 'cup')])
      await addRecipeToList(a)
      await plan('A', a)
      await plan('A', a)
      expect(await planListRecipes(WEEK, [a], NOW)).toBe(0)
      expect((await listWeekRecipes(WEEK)).filter((pick) => pick.listed)).toHaveLength(1)
    })

    it('empties the whole list, and can fill it from the week again', async () => {
      const { addManualItem, addWeekToList, clearList } = await load()
      await plan('A', await recipe('A', [ing('kale', 1, 'cup'), ing('leek', 1, null)]))
      await addWeekToList(WEEK, NOW)
      await addManualItem({ name: 'Foil' })
      await check('kale')
      expect(await clearList()).toBe(3)
      expect(await lines()).toEqual([])
      expect(await addWeekToList(WEEK, NOW)).toBe(1)
    })

    it('does not double a recipe already added from its own page', async () => {
      const { addRecipeToList, addWeekToList } = await load()
      const a = await recipe('A', [ing('kale', 1, 'cup')])
      await addRecipeToList(a)
      await plan('A', a)
      expect(await addWeekToList(WEEK, NOW)).toBe(0)
      expect(await lines()).toEqual(['1 cup kale'])
    })

    it('shops for a repeat even when last time left something unbought', async () => {
      const { addWeekToList, clearCheckedItems } = await load()
      const a = await recipe('A', [ing('kale', 1, 'cup'), ing('salt', null, null)])
      const nextWeek = new Date('2026-12-28T00:00:00Z')
      await plan('A', a)
      await addWeekToList(WEEK, NOW)
      await check('kale')
      await (await load()).createPlanItem({ weekStart: nextWeek, name: 'A', kind: 'recipe', source: 'mangia', recipeId: a })
      // Bought lines may or may not have been cleared by then.
      expect(await addWeekToList(nextWeek, NOW)).toBe(1)
      expect(await lines()).toEqual(['1 cup kale x', 'salt', '1 cup kale'])
      await check('kale')
      await clearCheckedItems()
      const { addRecipeToList, recipesOnList } = await load()
      expect((await recipesOnList()).size).toBe(0)
      expect(await addRecipeToList(a)).toBe('added')
      expect(await lines()).toEqual(['salt', '1 cup kale'])
    })

    it('adds a week once when two people press at the same moment', async () => {
      const { addWeekToList, addRecipeToList } = await load()
      const a = await recipe('A', [ing('kale', 1, 'cup')])
      await plan('A', a)
      const counts = await Promise.all([addWeekToList(WEEK, NOW), addWeekToList(WEEK, NOW)])
      expect(counts.sort()).toEqual([0, 1])
      const b = await recipe('B', [ing('corn', 1, null)])
      const results = await Promise.all([addRecipeToList(b), addRecipeToList(b)])
      expect(results.sort()).toEqual(['added', 'already'])
      expect(await lines()).toEqual(['1 cup kale', '1 corn'])
    })

    it('can put back a recipe planned by name, however it was typed', async () => {
      const { addWeekToList, removeRecipeFromList } = await load()
      const a = await recipe('Leek Soup', [ing('leek', 1, null)])
      await plan(' leek  soup', null)
      await addWeekToList(WEEK, NOW)
      await removeRecipeFromList(a)
      expect(await addWeekToList(WEEK, NOW)).toBe(1)
    })

    it('can put back a recipe that was taken off', async () => {
      const { addWeekToList, removeRecipeFromList, listWeekRecipes } = await load()
      const a = await recipe('A', [ing('kale', 1, 'cup')])
      await plan('A', a)
      await addWeekToList(WEEK, NOW)
      await removeRecipeFromList(a)
      expect(await lines()).toEqual([])
      expect((await listWeekRecipes(WEEK))[0].listed).toBe(false)
      expect(await addWeekToList(WEEK, NOW)).toBe(1)
    })
  })

  it('has sale prices only while a flyer is running', async () => {
    const { listCurrentSales } = await load()
    const { saveFlyer } = await import('./flyer')
    await recipe('A', [ing('pork tenderloin', 1, 'pound')])
    await saveFlyer({
      title: 'Weekly Flyer', skipped: 0,
      startsOn: new Date('2026-12-13T00:00:00Z'), endsOn: new Date('2026-12-26T00:00:00Z'),
      items: [{
        externalId: '1', name: 'Pork Tenderloin', description: null, department: null,
        priceText: '$2.99', savingsText: null, price: null, url: null,
      }],
    })
    const on = async (day: number) => (await listCurrentSales(new Date(2026, 11, day, 21)))?.sales.size ?? null
    expect([await on(12), await on(13), await on(26), await on(27)]).toEqual([null, 1, 1, null])
  })
})
