import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
import type { ParsedIngredient } from '@/lib/parsing/types'

let cleanup: () => void

beforeAll(() => {
  const testDb = createTestDatabase()
  process.env.DATABASE_URL = testDb.url
  cleanup = testDb.cleanup
})

afterAll(() => cleanup())

function ingredient(
  ingredientName: string,
  quantity: number | null,
  unit: string | null,
  rawText: string,
): ParsedIngredient {
  return {
    quantity, unit, ingredient: ingredientName, note: null,
    rawText, confidence: 'high',
  }
}

describe('createRecipe', () => {
  it('stores a recipe with its ingredients', async () => {
    const { createRecipe, getRecipe } = await import('./recipes')
    const id = await createRecipe({
      title: 'Garlic Pasta',
      instructions: 'Boil. Toss.',
      ingredients: [
        ingredient('spaghetti', 1, 'pound', '1 lb spaghetti'),
        ingredient('garlic', 4, 'clove', '4 cloves garlic'),
      ],
    })
    const recipe = await getRecipe(id)
    expect(recipe?.title).toBe('Garlic Pasta')
    expect(recipe?.ingredients).toHaveLength(2)
  })

  it('preserves rawText verbatim', async () => {
    const { createRecipe, getRecipe } = await import('./recipes')
    const id = await createRecipe({
      title: 'Raw Text Check',
      instructions: '',
      ingredients: [ingredient('olive oil', null, null, 'a good glug of olive oil')],
    })
    const recipe = await getRecipe(id)
    expect(recipe?.ingredients[0].rawText).toBe('a good glug of olive oil')
  })

  it('preserves ingredient ordering', async () => {
    const { createRecipe, getRecipe } = await import('./recipes')
    const id = await createRecipe({
      title: 'Ordering',
      instructions: '',
      ingredients: [
        ingredient('flour', 2, 'cup', '2 cups flour'),
        ingredient('salt', 1, 'teaspoon', '1 tsp salt'),
        ingredient('yeast', 1, 'package', '1 package yeast'),
      ],
    })
    const recipe = await getRecipe(id)
    expect(recipe?.ingredients.map((i) => i.ingredient.name)).toEqual([
      'flour', 'salt', 'yeast',
    ])
  })

  it('reuses a canonical ingredient across recipes', async () => {
    const { createRecipe, getRecipe } = await import('./recipes')
    const a = await createRecipe({
      title: 'A', instructions: '',
      ingredients: [ingredient('butter', 1, 'stick', '1 stick butter')],
    })
    const b = await createRecipe({
      title: 'B', instructions: '',
      ingredients: [ingredient('Butter', 2, 'stick', '2 sticks Butter')],
    })
    const ra = await getRecipe(a)
    const rb = await getRecipe(b)
    expect(rb?.ingredients[0].ingredientId).toBe(ra?.ingredients[0].ingredientId)
  })

  it('attaches tags', async () => {
    const { createRecipe, getRecipe } = await import('./recipes')
    const id = await createRecipe({
      title: 'Tagged', instructions: '', ingredients: [],
      tags: ['italian', 'weeknight'],
    })
    const recipe = await getRecipe(id)
    expect(recipe?.tags.map((t) => t.tag.name).sort()).toEqual([
      'italian', 'weeknight',
    ])
  })
})

describe('updateRecipe', () => {
  it('replaces the ingredient list', async () => {
    const { createRecipe, updateRecipe, getRecipe } = await import('./recipes')
    const id = await createRecipe({
      title: 'Before', instructions: '',
      ingredients: [ingredient('sugar', 1, 'cup', '1 cup sugar')],
    })
    await updateRecipe(id, {
      title: 'After', instructions: '',
      ingredients: [ingredient('honey', 2, 'tablespoon', '2 tbsp honey')],
    })
    const recipe = await getRecipe(id)
    expect(recipe?.title).toBe('After')
    expect(recipe?.ingredients).toHaveLength(1)
    expect(recipe?.ingredients[0].ingredient.name).toBe('honey')
  })
})

describe('deleteRecipe', () => {
  it('removes the recipe and its ingredient rows', async () => {
    const { createRecipe, deleteRecipe, getRecipe } = await import('./recipes')
    const id = await createRecipe({
      title: 'Doomed', instructions: '',
      ingredients: [ingredient('kale', 1, 'bunch', '1 bunch kale')],
    })
    expect(await deleteRecipe(id)).toBe(true)
    expect(await getRecipe(id)).toBeNull()
  })

  it('reports a missing recipe rather than throwing', async () => {
    // The route turns this into a 404. Prisma's delete raises on a missing
    // row, which would otherwise surface as a 500.
    const { deleteRecipe } = await import('./recipes')
    expect(await deleteRecipe('no-such-id')).toBe(false)
  })
})

describe('listRecipes', () => {
  it.each(['recent', 'time'] as const)('keeps only recipes with every tag, sorted by %s', async (sort) => {
    const { createRecipe, listRecipes } = await import('./recipes')
    const base = { instructions: '', ingredients: [] }
    const both = await createRecipe({ ...base, title: `Both ${sort}`, tags: [`gf-${sort}`, `df-${sort}`] })
    await createRecipe({ ...base, title: `One ${sort}`, tags: [`gf-${sort}`] })

    expect(await listRecipes({ sort, tags: [`gf-${sort}`] })).toHaveLength(2)
    const found = await listRecipes({ sort, tags: [`gf-${sort}`, `df-${sort}`] })
    expect(found.map((recipe) => recipe.id)).toEqual([both])
  })

  it("sorts by total time when sort is 'time'", async () => {
    const { createRecipe, listRecipes } = await import('./recipes')
    // Inserted slowest-first so a createdAt fallback would invert the result.
    await createRecipe({
      title: 'Slow Braise', instructions: '', prepMinutes: 30, cookMinutes: 180,
      ingredients: [ingredient('beef chuck', 1, 'kilogram', '1 kg beef chuck')],
    })
    await createRecipe({
      title: 'Quick Toast', instructions: '', prepMinutes: 2, cookMinutes: 3,
      ingredients: [ingredient('bread', 1, 'slice', '1 slice bread')],
    })

    const byTime = await listRecipes({ sort: 'time' })
    const titles = byTime.map((r) => r.title)
    expect(titles.indexOf('Quick Toast')).toBeLessThan(titles.indexOf('Slow Braise'))
  })

  it('treats a null prep or cook time as zero when sorting', async () => {
    const { createRecipe, listRecipes } = await import('./recipes')
    await createRecipe({
      title: 'Untimed', instructions: '',
      ingredients: [ingredient('water', 1, 'cup', '1 cup water')],
    })
    const byTime = await listRecipes({ sort: 'time' })
    expect(byTime[0].title).toBe('Untimed')
  })
})

describe('notes', () => {
  it('round-trips notes through create, update, and clearing', async () => {
    const { createRecipe, updateRecipe, getRecipe } = await import('./recipes')
    const id = await createRecipe({
      title: 'Braise',
      instructions: 'Sear. Simmer.',
      notes: 'Halved the salt.\n\nNeeded 10 more minutes.',
      ingredients: [ingredient('beef', 2, 'pound', '2 lb beef')],
    })
    expect((await getRecipe(id))?.notes).toBe(
      'Halved the salt.\n\nNeeded 10 more minutes.',
    )

    await updateRecipe(id, {
      title: 'Braise', instructions: 'Sear. Simmer.',
      notes: 'Use the smaller pot.', ingredients: [],
    })
    expect((await getRecipe(id))?.notes).toBe('Use the smaller pot.')

    // Clearing the field must actually null it out rather than being treated
    // as "no change" -- otherwise a deleted note silently comes back.
    await updateRecipe(id, {
      title: 'Braise', instructions: 'Sear. Simmer.',
      notes: null, ingredients: [],
    })
    expect((await getRecipe(id))?.notes).toBeNull()
  })

  it('defaults to null when a recipe is saved without notes', async () => {
    const { createRecipe, getRecipe } = await import('./recipes')
    const id = await createRecipe({
      title: 'Toast', instructions: 'Toast it.', ingredients: [],
    })
    expect((await getRecipe(id))?.notes).toBeNull()
  })
})
