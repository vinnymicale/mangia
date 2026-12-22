import { describe, it, expect, beforeAll, afterAll } from 'vitest'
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

describe('generateShoppingList', () => {
  it('builds a list from selected recipes', async () => {
    const { createRecipe } = await import('./recipes')
    const { generateShoppingList, getShoppingList } = await import('./shoppingList')
    const a = await createRecipe({
      title: 'A', instructions: '',
      ingredients: [ing('flour', 2, 'cup'), ing('egg', 2, null)],
    })
    const b = await createRecipe({
      title: 'B', instructions: '',
      ingredients: [ing('flour', 1, 'cup'), ing('milk', 1, 'cup')],
    })
    const listId = await generateShoppingList([a, b], { name: 'Week 1' })
    const list = await getShoppingList(listId)
    expect(list?.name).toBe('Week 1')
    const flour = list!.items.find((i) => i.ingredient?.name === 'flour')!
    expect(flour.quantity).toBe(3)
    expect(list!.items).toHaveLength(3)
  })

  it('excludes pantry staples', async () => {
    const { createRecipe } = await import('./recipes')
    const { resolveIngredient } = await import('./ingredients')
    const { db } = await import('./client')
    const { generateShoppingList, getShoppingList } = await import('./shoppingList')

    const salt = await resolveIngredient('salt')
    await db.pantryStaple.upsert({
      where: { ingredientId: salt.id },
      create: { name: salt.name, ingredientId: salt.id },
      update: {},
    })

    const id = await createRecipe({
      title: 'Salty', instructions: '',
      ingredients: [ing('salt', 1, 'teaspoon'), ing('pepper', 1, 'teaspoon')],
    })
    const list = await getShoppingList(
      await generateShoppingList([id], { excludeStaples: true }),
    )
    expect(list!.items.map((i) => i.ingredient?.name)).toEqual(['pepper'])
  })

  it('links each item back to its source recipes', async () => {
    const { createRecipe } = await import('./recipes')
    const { generateShoppingList, getShoppingList } = await import('./shoppingList')
    const a = await createRecipe({
      title: 'C', instructions: '', ingredients: [ing('butter', 1, 'cup')],
    })
    const b = await createRecipe({
      title: 'D', instructions: '', ingredients: [ing('butter', 1, 'cup')],
    })
    const list = await getShoppingList(await generateShoppingList([a, b]))
    expect(list!.items[0].sources).toHaveLength(2)
  })
})

describe('addRecipeToList', () => {
  const NOW = new Date(2026, 11, 22, 12)

  it('adds to the lines already there, and unchecks what is now short', async () => {
    const { createRecipe } = await import('./recipes')
    const { generateShoppingList, getShoppingList, addRecipeToList, addManualItem, toggleItemChecked } =
      await import('./shoppingList')
    const a = await createRecipe({
      title: 'Add A', instructions: '',
      ingredients: [ing('oats', 1, 'cup'), ing('honey', null, null), ing('nutmeg', 1, 'teaspoon')],
    })
    const b = await createRecipe({
      title: 'Add B', instructions: '',
      ingredients: [ing('oats', 8, 'tablespoon'), ing('honey', null, null), ing('dates', 3, null)],
    })
    const listId = await generateShoppingList([a])
    await addManualItem(listId, { name: 'dates' })
    for (const item of (await getShoppingList(listId))!.items) await toggleItemChecked(item.id, true)

    expect(await addRecipeToList(listId, b, NOW)).toEqual({ added: true })
    const rows = (await getShoppingList(listId))!.items.map((i) => [
      i.ingredient!.name, i.quantity, i.unit, i.checked, i.changeNote, i.sources.length,
    ])
    expect(rows).toEqual([
      ['oats', 1.5, 'cup', false, 'More needed: you had 1 cup', 2],
      ['honey', null, null, true, null, 2],
      ['nutmeg', 1, 'teaspoon', true, null, 1],
      ['dates', null, null, true, null, 0],
      ['dates', 3, null, false, null, 1],
    ])
  })

  it('changes nothing the second time, and says what each list has', async () => {
    const { createRecipe } = await import('./recipes')
    const { generateShoppingList, getShoppingList, addRecipeToList, listsForRecipe } =
      await import('./shoppingList')
    const id = await createRecipe({
      title: 'Twice', instructions: '', ingredients: [ing('quinoa', 1, 'cup')],
    })
    const listId = await generateShoppingList([])
    const has = async () => (await listsForRecipe(id)).find((list) => list.id === listId)?.hasRecipe
    expect(await has()).toBe(false)
    expect(await addRecipeToList(listId, id, NOW)).toEqual({ added: true })
    expect(await addRecipeToList(listId, id, NOW)).toEqual({ added: false })
    expect(await has()).toBe(true)
    expect((await getShoppingList(listId))!.items.map((i) => i.quantity)).toEqual([1])
  })

  it('puts it on the plan for a week’s list, so an update keeps it', async () => {
    const { createRecipe } = await import('./recipes')
    const { createPlanItem, listWeekRecipes } = await import('./plan')
    const { getShoppingList, addRecipeToList, syncWeekList } = await import('./shoppingList')
    const week = new Date('2026-12-21T00:00:00Z')
    const a = await createRecipe({ title: 'Week A', instructions: '', ingredients: [ing('barley', 1, 'cup')] })
    const b = await createRecipe({ title: 'Week B', instructions: '', ingredients: [ing('barley', 2, 'cup')] })
    await createPlanItem({ weekStart: week, name: 'Week A', kind: 'recipe', source: 'mangia', recipeId: a })
    const listId = (await syncWeekList(week, NOW))!

    expect(await addRecipeToList(listId, b, NOW)).toEqual({ added: true })
    expect(await addRecipeToList(listId, b, NOW)).toEqual({ added: false })
    await syncWeekList(week, NOW)
    expect((await getShoppingList(listId))!.items.map((i) => i.quantity)).toEqual([3])
    expect((await listWeekRecipes(week)).map((pick) => pick.recipeId)).toEqual([a, b])
  })

  it('reports a missing list or recipe', async () => {
    const { generateShoppingList, addRecipeToList } = await import('./shoppingList')
    expect(await addRecipeToList('nope', 'nope', NOW)).toBeNull()
    expect(await addRecipeToList(await generateShoppingList([]), 'nope', NOW)).toBeNull()
  })
})

describe('toggleItemChecked', () => {
  it('marks an item checked and back', async () => {
    const { createRecipe } = await import('./recipes')
    const { generateShoppingList, getShoppingList, toggleItemChecked } =
      await import('./shoppingList')
    const id = await createRecipe({
      title: 'E', instructions: '', ingredients: [ing('rice', 1, 'cup')],
    })
    const listId = await generateShoppingList([id])
    const before = await getShoppingList(listId)
    await toggleItemChecked(before!.items[0].id, true)
    const after = await getShoppingList(listId)
    expect(after!.items[0].checked).toBe(true)
  })
})

describe('addManualItem', () => {
  it('links an item whose name is a known ingredient', async () => {
    const { resolveIngredient } = await import('./ingredients')
    const { generateShoppingList, addManualItem } = await import('./shoppingList')
    await resolveIngredient('shallot')
    const listId = await generateShoppingList([])
    const item = await addManualItem(listId, { name: 'Shallot', quantity: 2, unit: null })
    expect(item.ingredient?.name).toBe('shallot')
    expect(item.manualText).toBeNull()
  })

  it('follows an alias to the canonical ingredient', async () => {
    const { resolveIngredient, linkAlias } = await import('./ingredients')
    const { generateShoppingList, addManualItem } = await import('./shoppingList')
    await resolveIngredient('coriander')
    await linkAlias('cilantro', 'coriander')
    const listId = await generateShoppingList([])
    const item = await addManualItem(listId, { name: 'cilantro' })
    expect(item.ingredient?.name).toBe('coriander')
  })

  it('keeps an unrecognized name as manual text without inventing an ingredient', async () => {
    // "batteries" is not food. Creating an Ingredient row for it would leak
    // into pantry matching and the unknown-ingredient prompts forever.
    const { db } = await import('./client')
    const { generateShoppingList, addManualItem } = await import('./shoppingList')
    const listId = await generateShoppingList([])
    const item = await addManualItem(listId, { name: 'Batteries', quantity: 4, unit: null })
    expect(item.ingredientId).toBeNull()
    expect(item.manualText).toBe('Batteries')
    expect(item.quantity).toBe(4)
    expect(await db.ingredient.count({ where: { name: 'batteries' } })).toBe(0)
  })
})

describe('deleteShoppingList', () => {
  it('removes the list and its items', async () => {
    const { db } = await import('./client')
    const { generateShoppingList, addManualItem, getShoppingList, deleteShoppingList } =
      await import('./shoppingList')
    const listId = await generateShoppingList([])
    await addManualItem(listId, { name: 'Twine' })
    expect(await deleteShoppingList(listId)).toBe(true)
    expect(await getShoppingList(listId)).toBeNull()
    expect(await db.shoppingListItem.count({ where: { listId } })).toBe(0)
  })

  it('reports a missing list rather than throwing', async () => {
    const { deleteShoppingList } = await import('./shoppingList')
    expect(await deleteShoppingList('no-such-id')).toBe(false)
  })
})

describe('clearCheckedItems', () => {
  it('removes only the checked items and reports how many went', async () => {
    const { db } = await import('./client')
    const { generateShoppingList, addManualItem, toggleItemChecked, clearCheckedItems } =
      await import('./shoppingList')
    const listId = await generateShoppingList([])
    const bought = await addManualItem(listId, { name: 'Cling film' })
    await addManualItem(listId, { name: 'Bin bags' })
    await toggleItemChecked(bought.id, true)

    expect(await clearCheckedItems(listId)).toBe(1)
    const left = await db.shoppingListItem.findMany({ where: { listId } })
    expect(left).toHaveLength(1)
    expect(left[0]!.checked).toBe(false)
  })

  it('leaves other lists alone', async () => {
    const { db } = await import('./client')
    const { generateShoppingList, addManualItem, toggleItemChecked, clearCheckedItems } =
      await import('./shoppingList')
    const mine = await generateShoppingList([])
    const theirs = await generateShoppingList([])
    const a = await addManualItem(mine, { name: 'Sponges' })
    const b = await addManualItem(theirs, { name: 'Matches' })
    await toggleItemChecked(a.id, true)
    await toggleItemChecked(b.id, true)

    expect(await clearCheckedItems(mine)).toBe(1)
    expect(await db.shoppingListItem.count({ where: { listId: theirs } })).toBe(1)
  })

  it('reports zero when nothing is checked', async () => {
    const { generateShoppingList, addManualItem, clearCheckedItems } =
      await import('./shoppingList')
    const listId = await generateShoppingList([])
    await addManualItem(listId, { name: 'Skewers' })
    expect(await clearCheckedItems(listId)).toBe(0)
  })
})
