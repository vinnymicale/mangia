import { db } from './client'
import { getFlyerForWeek } from './flyer'
import { listSales } from './flyerMatch'
import { getNutritionData } from './nutrition'
import { NOT_QUICK, titleKey } from './plan'
import { resolveConfig } from '@/lib/config'
import { formatSale } from '@/lib/flyer/flyer-shared'
import type { FlyerStatus } from '@/lib/flyer/pick'
import { computeRecipeNutrition } from '@/lib/nutrition/compute'
import { pickNutrients } from '@/lib/nutrition/types'
import { calendarDay, startOfWeek } from '@/lib/plan/dates'
import { suggestRecipes, type HiddenRecipe, type SuggestRecipe, type Swap } from '@/lib/plan/suggest'

/** More than anyone reads, and enough to survive skipping a few. */
const LIMIT = 12

export interface ShopRecipe {
  id: string
  title: string
  servings: number | null
  minutes: number
  /** Per serving; null when that is not known. */
  kcal: number | null
  protein: number | null
  tags: string[]
  /** Names only, so the list can be searched by what is in a dish. */
  ingredients: string[]
}

export interface ShopSuggestions {
  flyer: { title: string; startsOn: Date; endsOn: Date; status: FlyerStatus } | null
  /** Flyer matches waiting on an answer. */
  openQuestions: number
  suggestions: (ShopRecipe & {
    reasons: string[]
    /** Stays the same when the recipe in this place is swapped. */
    slot: string
    alternatives: { product: string; ingredient: string; sale: string; recipes: ShopRecipe[] }[]
  })[]
  hidden: HiddenRecipe[]
  library: ShopRecipe[]
}

/**
 * Everything the weekly shop needs to choose from, for one week.
 *
 * A plan entry counts as a recipe by its title as well as its link: a name
 * typed on the Plan board carries no recipe id, and a history that ignored
 * those would keep suggesting last week's dinners.
 */
export async function getShopSuggestions(
  week: Date,
  now: Date,
  swaps: Swap[] = [],
): Promise<ShopSuggestions> {
  const weekStart = startOfWeek(week)
  const today = calendarDay(now)
  const on = weekStart > today ? weekStart : today

  const [config, rows, planItems, staples, flyer] = await Promise.all([
    resolveConfig(),
    db.recipe.findMany({
      include: {
        ingredients: { include: { ingredient: true }, orderBy: { sortOrder: 'asc' } },
        tags: { include: { tag: true } },
        cookLogs: { orderBy: { cookedAt: 'desc' }, take: 1 },
        nutritionOverride: true,
      },
      orderBy: { title: 'asc' },
    }),
    db.planItem.findMany({
      where: { weekStart: { lte: weekStart }, ...NOT_QUICK },
      select: { name: true, recipeId: true, weekStart: true, slots: { select: { date: true } } },
    }),
    db.pantryStaple.findMany({ select: { ingredientId: true } }),
    getFlyerForWeek(weekStart, today),
  ])

  const { nutrition, weights } = await getNutritionData(
    rows.flatMap((row) => row.ingredients.map((link) => link.ingredientId)),
  )
  // An expired price is no reason to cook anything.
  const { sales, open } =
    flyer && flyer.status !== 'expired' ? await listSales(flyer) : { sales: new Map(), open: 0 }

  const idByTitle = new Map(rows.map((row) => [titleKey(row.title), row.id]))
  const pickedIds = new Set<string>()
  const plannedOn = new Map<string, Date>()
  for (const item of planItems) {
    const id = item.recipeId ?? idByTitle.get(titleKey(item.name))
    if (id === undefined) continue
    if (item.weekStart.getTime() === weekStart.getTime()) {
      pickedIds.add(id)
      continue
    }
    // The day it was on the board for; the week it was pooled in otherwise.
    const days = item.slots.map((slot) => slot.date).filter((date) => date <= on)
    for (const date of days.length > 0 ? days : [item.weekStart]) {
      const latest = plannedOn.get(id)
      if (!latest || date > latest) plannedOn.set(id, date)
    }
  }

  const library = new Map<string, ShopRecipe>()
  const candidates = rows.map((row): SuggestRecipe => {
    const estimate = computeRecipeNutrition(
      {
        servings: row.servings,
        lines: row.ingredients.map((link) => ({
          recipeIngredientId: link.id,
          ingredientId: link.ingredientId,
          name: link.ingredient.name,
          quantity: link.quantity,
          unit: link.unit,
        })),
      },
      nutrition,
      weights,
      row.nutritionOverride
        ? { ...pickNutrients(row.nutritionOverride), note: row.nutritionOverride.note }
        : null,
    )
    // Whole-recipe totals would make every big batch look high in protein.
    const totals =
      estimate.source !== 'none' && estimate.basis === 'serving' ? estimate.totals : null
    const tags = row.tags.map((link) => link.tag.name)

    library.set(row.id, {
      id: row.id,
      title: row.title,
      servings: row.servings,
      minutes: (row.prepMinutes ?? 0) + (row.cookMinutes ?? 0),
      kcal: totals?.kcal ?? null,
      protein: totals?.protein ?? null,
      tags,
      ingredients: row.ingredients.map((link) => link.ingredient.name),
    })

    const cooked = row.cookLogs[0]?.cookedAt ?? row.lastCookedAt
    const planned = plannedOn.get(row.id)
    return {
      id: row.id,
      title: row.title,
      tags,
      ingredients: row.ingredients.map(({ ingredient }) => ingredient),
      nutrition: totals,
      lastUsed:
        cooked && (!planned || cooked >= planned)
          ? { on: cooked, how: 'cooked' }
          : planned
            ? { on: planned, how: 'planned' }
            : null,
    }
  })

  const { suggestions, hidden } = suggestRecipes({
    recipes: candidates,
    sales: new Map(
      [...sales].map(([id, item]) => [
        id, { product: item.externalId, percentOff: item.percentOff, text: formatSale(item) },
      ]),
    ),
    stapleIds: new Set(staples.map((staple) => staple.ingredientId)),
    pickedIds,
    diet: config.diet,
    on,
    limit: LIMIT,
    swaps,
  })

  return {
    flyer: flyer && {
      title: flyer.title, startsOn: flyer.startsOn, endsOn: flyer.endsOn, status: flyer.status,
    },
    openQuestions: open,
    suggestions: suggestions.map(({ id, slot, reasons, alternatives }) => ({
      ...library.get(id)!,
      slot,
      reasons,
      alternatives: alternatives.map(({ recipeIds, ...item }) => ({
        ...item,
        recipes: recipeIds.map((recipeId) => library.get(recipeId)!),
      })),
    })),
    hidden,
    library: [...library.values()],
  }
}
