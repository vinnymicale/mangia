import { db } from './client'
import { getNutritionData } from './nutrition'
import { computeRecipeNutrition } from '@/lib/nutrition/compute'
import { pickNutrients } from '@/lib/nutrition/types'
import { MACRO_KEYS, MACRO_LABELS, pickMacros, type Macros, type SlotMacros } from '@/lib/plan/macros'

function withGap(macros: Macros, gap: string | null, none: string): SlotMacros {
  if (MACRO_KEYS.every((key) => macros[key] === null)) return { macros: null, gap: none }
  if (gap !== null) return { macros, gap }
  const missing = MACRO_KEYS.filter((key) => macros[key] === null)
  if (missing.length === 0) return { macros, gap: null }
  return {
    macros,
    gap: missing.length === 1 ? `${MACRO_LABELS[missing[0]].toLowerCase()} not known` : 'some macros missing',
  }
}

/**
 * One serving of each recipe, from what is already stored. Looks nothing up:
 * opening a recipe is what does that.
 */
export async function recipeMacros(recipeIds: string[]): Promise<Map<string, SlotMacros>> {
  const ids = [...new Set(recipeIds)]
  if (ids.length === 0) return new Map()
  const recipes = await db.recipe.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      servings: true,
      nutritionOverride: true,
      ingredients: { include: { ingredient: { select: { name: true } } } },
    },
  })
  const { nutrition, weights } = await getNutritionData(
    recipes.flatMap((recipe) => recipe.ingredients.map((line) => line.ingredientId)),
  )

  return new Map(
    recipes.map((recipe) => {
      const { nutritionOverride: override } = recipe
      const result = computeRecipeNutrition(
        {
          servings: recipe.servings,
          lines: recipe.ingredients.map((line) => ({
            recipeIngredientId: line.id,
            ingredientId: line.ingredientId,
            name: line.ingredient.name,
            quantity: line.quantity,
            unit: line.unit,
          })),
        },
        nutrition,
        weights,
        override ? { ...pickNutrients(override), note: override.note } : null,
      )
      if (result.source === 'none') {
        return [recipe.id, { macros: null, gap: 'no nutrition data' }]
      }
      // The whole pot is not what one person eats.
      if (result.basis === 'recipe') return [recipe.id, { macros: null, gap: 'no serving count' }]
      const partly = result.source === 'estimate' && result.counted < result.countable
      return [
        recipe.id,
        withGap(
          pickMacros(result.totals),
          partly ? 'some ingredients not counted' : null,
          'no nutrition data',
        ),
      ]
    }),
  )
}

export function quickAddMacros(quickAdd: Macros): SlotMacros {
  return withGap(pickMacros(quickAdd), null, 'no macros entered')
}
