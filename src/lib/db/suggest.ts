import { db } from './client'
import { getFlyerForWeek } from './flyer'
import { listSales } from './flyerMatch'
import { getNutritionData } from './nutrition'
import { listMembers } from './household'
import { listWeekRecipes, NOT_QUICK, titleKey } from './plan'
import { balanceDays, openMeals, placeDishes, replaceableItems, waitingDishes } from './weekDays'
import { applyPreplan } from './preplan'
import { resolveConfig } from '@/lib/config'
import { formatSale } from '@/lib/flyer/flyer-shared'
import type { FlyerStatus } from '@/lib/flyer/pick'
import { computeRecipeNutrition } from '@/lib/nutrition/compute'
import { pickNutrients } from '@/lib/nutrition/types'
import { calendarDay, daysOfWeek, startOfWeek } from '@/lib/plan/dates'
import { hasGoals, type GoalPerson } from '@/lib/plan/goals'
import { fewestRecipes, splitRecipes, type MealCell } from '@/lib/plan/meals'
import type { Preplan } from '@/lib/plan/preplan'
import { MACRO_KEYS, NO_MACROS, pickMacros, type Macros } from '@/lib/plan/macros'
import { suggestRecipes, type HiddenRecipe, type SuggestInput, type SuggestRecipe, type Swap } from '@/lib/plan/suggest'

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
  carbs: number | null
  fat: number | null
  fiber: number | null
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
  /** Somebody has goals, and they are part of the ranking. */
  goals: boolean
  /** Somebody has goals, whether or not they are being used. */
  goalsSet: boolean
  library: ShopRecipe[]
}

/**
 * Everyone with goals, and what the quick adds already on their week bring to
 * a day. Averaged over the days that have one, so a shake put on the first few
 * days of a week still being planned counts as the habit it is.
 */
async function goalPeople(weekStart: Date): Promise<GoalPerson[]> {
  const members = (await listMembers()).filter((member) => hasGoals(member.goals))
  if (members.length === 0) return []
  const slots = await db.planSlot.findMany({
    where: {
      memberId: { in: members.map((member) => member.id) },
      date: { gte: weekStart, lt: new Date(weekStart.getTime() + 7 * DAY_MS) },
      item: { kind: 'quick' },
      // The generator's own answers are not habits to plan around.
      auto: false,
    },
    select: { memberId: true, date: true, item: { select: { quickAdd: true } } },
  })
  return members.map(({ id, name, goals }) => {
    const own = slots.filter((slot) => slot.memberId === id)
    const days = new Set(own.map((slot) => slot.date.getTime())).size
    const daily: Macros = { ...NO_MACROS }
    for (const { item } of own) {
      if (item.quickAdd === null) continue
      const macros = pickMacros(item.quickAdd)
      for (const key of MACRO_KEYS) {
        if (macros[key] !== null) daily[key] = (daily[key] ?? 0) + macros[key] / days
      }
    }
    return { name, goals, daily }
  })
}

const DAY_MS = 86_400_000

/** How close another week has to be for its recipes to be too soon again. */
const NEARBY_MS = 14 * DAY_MS

/**
 * Everything the weekly shop needs to choose from, for one week.
 *
 * A plan entry counts as a recipe by its title as well as its link: a name
 * typed on the Plan board carries no recipe id, and a history that ignored
 * those would keep suggesting last week's dinners.
 */
async function loadShop(week: Date, now: Date) {
  const weekStart = startOfWeek(week)
  const today = calendarDay(now)
  const on = weekStart > today ? weekStart : today

  const [config, rows, planItems, staples, flyer, people, picks] = await Promise.all([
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
      where: { weekStart: { lte: new Date(weekStart.getTime() + NEARBY_MS) }, ...NOT_QUICK },
      select: { name: true, recipeId: true, weekStart: true, slots: { select: { date: true } } },
    }),
    db.pantryStaple.findMany({ select: { ingredientId: true } }),
    getFlyerForWeek(weekStart, today),
    goalPeople(weekStart),
    listWeekRecipes(weekStart),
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
  /** In a week close enough that having it again would feel like a repeat. */
  const nearby = new Set<string>()
  for (const item of planItems) {
    const id = item.recipeId ?? idByTitle.get(titleKey(item.name))
    if (id === undefined) continue
    if (item.weekStart.getTime() === weekStart.getTime()) {
      pickedIds.add(id)
      continue
    }
    if (item.weekStart.getTime() >= weekStart.getTime() - NEARBY_MS) nearby.add(id)
    // A week still to come says nothing about when it was last had.
    if (item.weekStart > weekStart) continue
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
      carbs: totals?.carbs ?? null,
      fat: totals?.fat ?? null,
      fiber: totals?.fiber ?? null,
      tags,
      ingredients: row.ingredients.map((link) => link.ingredient.name),
    })

    const cooked = row.cookLogs[0]?.cookedAt ?? row.lastCookedAt
    const planned = plannedOn.get(row.id)
    return {
      id: row.id,
      title: row.title,
      tags,
      ingredients: row.ingredients.map(({ ingredient, quantity, unit }) => ({
        id: ingredient.id, name: ingredient.name, category: ingredient.category, quantity, unit,
      })),
      nutrition: totals,
      lastUsed:
        cooked && (!planned || cooked >= planned)
          ? { on: cooked, how: 'cooked' }
          : planned
            ? { on: planned, how: 'planned' }
            : null,
    }
  })

  const input: SuggestInput = {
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
    // Switched off, the ranking is what it is for a household without goals.
    people: config.plan.suggestByGoals ? people : [],
    pickedTimes: new Map(
      picks.flatMap((pick) => (pick.recipeId === null ? [] : [[pick.recipeId, pick.nights]])),
    ),
  }
  return { input, library, nearby, flyer, open, picks, config, goalsSet: people.length > 0 }
}

export async function getShopSuggestions(
  week: Date,
  now: Date,
  swaps: Swap[] = [],
): Promise<ShopSuggestions> {
  const { input, library, flyer, open, goalsSet } = await loadShop(week, now)
  const { suggestions, hidden } = suggestRecipes({ ...input, swaps })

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
    goals: (input.people ?? []).length > 0,
    goalsSet,
    library: [...library.values()],
  }
}

/**
 * Points of pure chance when generating. Enough to reorder recipes that are
 * about as good as each other, not enough to put a poor one ahead of a good one.
 */
const CHANCE = 20

/** Fills last, when nothing else is left. */
const LAST_RESORT = -1000

export interface GenerateOptions {
  /** What is decided already, put on its days before anything is chosen. */
  preplan?: Preplan
  /** The meals to have a recipe for. Every dinner, when nobody says. */
  meals?: MealCell[]
  /** How many different recipes. Fewer than there are meals makes leftovers. */
  recipes?: number
  random?: () => number
}

export interface Generated {
  added: number
  removed: number
  /** Meals that now have a dish. */
  meals: number
  sides: number
  /** Meals that were asked for and got none. */
  open: number
}

const DINNERS: MealCell[] = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, meal: 'dinner' }))

/**
 * Picks recipes for the meals of a week that want one, with quick adds beside
 * them where goals call for them. `replace` first takes out the picks nothing
 * depends on yet: not on the shopping list, and not on a day somebody chose.
 * Recipes already in the week and on no day are used before any new one.
 *
 * Uses the same ranking as the suggestions, plus some chance, and leaves
 * recipes from the weeks close by until last, so no two weeks come out alike.
 */
export async function generateWeek(
  week: Date,
  now: Date,
  mode: 'fill' | 'replace',
  { preplan, meals = DINNERS, recipes = meals.length, random = Math.random }: GenerateOptions = {},
): Promise<Generated> {
  const weekStart = startOfWeek(week)
  if (preplan) await applyPreplan(weekStart, now, preplan)
  const [{ input, library, nearby, picks }, free] = await Promise.all([
    loadShop(weekStart, now),
    replaceableItems(weekStart, now),
  ])
  const freeIds = new Set(mode === 'replace' ? free : [])
  const [cells, waiting] = await Promise.all([
    openMeals(weekStart, now, meals, freeIds),
    waitingDishes(weekStart).then((dishes) => dishes.filter((dish) => !freeIds.has(dish.itemId))),
  ])
  const replaced = new Set(input.pickedIds)
  const kept = new Set(picks.filter((pick) => !freeIds.has(pick.itemId)).flatMap((pick) => pick.recipeId ?? []))

  // Breakfasts have recipes of their own, and nobody wants one of those for dinner.
  const isBreakfast = (recipe: { tags: string[] }) => recipe.tags.includes('breakfast')
  const wanted = splitRecipes(cells, Math.max(recipes, fewestRecipes(cells)))
  const groups = [true, false].map((breakfast) => {
    const open = cells.filter((cell) => (cell.meal === 'breakfast') === breakfast)
    const have = waiting.filter((dish) => dish.breakfast === breakfast)
    const { suggestions } = suggestRecipes({
      ...input,
      recipes: input.recipes.filter((recipe) => isBreakfast(recipe) === breakfast),
      pickedIds: kept,
      limit: Math.max(0, wanted[breakfast ? 'breakfast' : 'other'] - have.length),
      asSet: true,
      adjust: (id) => random() * CHANCE + (nearby.has(id) || replaced.has(id) ? LAST_RESORT : 0),
    })
    return { open, have, ids: suggestions.map(({ id }) => id) }
  })
  const added = groups.reduce((sum, { ids }) => sum + ids.length, 0)
  // Nothing to put in their place: better the old picks than an empty week.
  if (cells.length > 0 && added === 0 && freeIds.size > 0 && waiting.length === 0) {
    const sides = await balanceDays(daysOfWeek(weekStart), now)
    return { added: 0, removed: 0, meals: 0, sides, open: cells.length }
  }

  await db.planItem.deleteMany({ where: { id: { in: [...freeIds] } } })
  let filled = 0
  for (const { open, have, ids } of groups) {
    const fresh = await db.$transaction(
      ids.map((id) => {
        const recipe = library.get(id)!
        return db.planItem.create({
          data: {
            weekStart, name: recipe.title, kind: 'recipe', source: 'mangia',
            recipeId: id, servings: recipe.servings,
          },
        })
      }),
    )
    filled += await placeDishes(
      weekStart,
      [...have, ...fresh.map((item) => ({ itemId: item.id, servings: item.servings, scales: true }))],
      open,
    )
  }
  const sides = await balanceDays(daysOfWeek(weekStart), now)
  return { added, removed: freeIds.size, meals: filled, sides, open: cells.length - filled }
}
