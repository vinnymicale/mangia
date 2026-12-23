import { db } from './client'
import { canonicalNames } from './ingredients'
import { listStaples } from './staples'

export interface LeftoverMatch {
  recipeId: string
  title: string
  /** What the recipe needs besides the leftover itself and the staples. */
  otherIngredients: string[]
  totalCount: number
}

/**
 * The inverse of the pantry search: not "here is everything I have, what can
 * I make?" but "this one thing is going off tonight, what uses it?"
 *
 * Coverage ranking would be wrong here. The pantry search scores a recipe by
 * how much of it the user already has, because they are shopping for nothing;
 * a leftover lookup assumes a shop is fine and asks only how much effort the
 * recipe adds. So the shortest ingredient list wins: ricotta on toast beats
 * lasagne when the ricotta is what needs eating.
 */
export async function recipesUsing(name: string): Promise<LeftoverMatch[]> {
  const [canonical] = await canonicalNames([name])
  if (canonical === undefined) return []

  const [recipes, staples] = await Promise.all([
    db.recipe.findMany({
      where: { ingredients: { some: { ingredient: { name: canonical } } } },
      include: { ingredients: { include: { ingredient: true } } },
    }),
    listStaples(),
  ])
  const always = new Set(staples.map((staple) => staple.ingredientId))

  const matches = recipes.map((recipe) => ({
    recipeId: recipe.id,
    title: recipe.title,
    otherIngredients: recipe.ingredients
      .filter((row) => row.ingredient.name !== canonical && !always.has(row.ingredientId))
      .map((row) => row.ingredient.name),
    totalCount: recipe.ingredients.length,
  }))

  // Ties break on title so the list is stable between renders; a leftover is
  // looked up repeatedly over a couple of days and a shuffling list reads as
  // if the answer changed.
  matches.sort(
    (a, b) =>
      a.otherIngredients.length - b.otherIngredients.length || a.title.localeCompare(b.title),
  )
  return matches
}

export interface LeftoverSuggestion {
  name: string
  recipeCount: number
}

/**
 * Ingredients worth looking up, most useful first.
 *
 * The page needs something to offer before the user has typed anything, and
 * an alphabetical dump of every ingredient ever saved is not it. Only names
 * used by two or more recipes qualify: a one-off can only ever return the
 * single recipe it came from, which is not an answer to "what else uses this?"
 */
export async function suggestLeftovers(limit: number): Promise<LeftoverSuggestion[]> {
  const ingredients = await db.ingredient.findMany({
    include: { _count: { select: { recipeIngredients: true } } },
  })

  return ingredients
    .map((ingredient) => ({
      name: ingredient.name,
      recipeCount: ingredient._count.recipeIngredients,
    }))
    .filter((row) => row.recipeCount > 1)
    .sort((a, b) => b.recipeCount - a.recipeCount || a.name.localeCompare(b.name))
    .slice(0, limit)
}
