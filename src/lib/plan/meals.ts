import type { Meal } from '@/app/plan/window'

/**
 * Which meals of a week get a recipe, and which get leftovers of one. Shapes
 * and rules only, so the dialog can say what generating is going to do.
 */

/** Meals a recipe can be for. Snacks come from the quick adds. */
export const COOKED = ['breakfast', 'lunch', 'dinner'] as const satisfies Meal[]

export interface MealCell {
  /** 0 for Monday. */
  day: number
  meal: (typeof COOKED)[number]
}

export const cellKey = ({ day, meal }: { day: number; meal: Meal }) => `${meal}:${day}`

export const isCooked = (meal: Meal): meal is MealCell['meal'] => meal !== 'snack'

/** Who a recipe at some meal would be for, by member id. */
export interface Room {
  lanes: string[]
  /** Everybody has a quick add there already, so only when it is asked for. */
  beside: boolean
}

/**
 * Whoever has nothing at a meal yet. When everybody has, but some only a quick
 * add, a dish can still go beside that. An empty id is there for everybody.
 */
export function roomAt(everyone: string[], there: { lane: string; quick: boolean }[]): Room {
  const without = (taken: typeof there) =>
    taken.some(({ lane }) => lane === '')
      ? []
      : everyone.filter((id) => taken.every(({ lane }) => lane !== id))
  const empty = without(there)
  return empty.length > 0
    ? { lanes: empty, beside: false }
    : { lanes: without(there.filter(({ quick }) => !quick)), beside: true }
}

/** How long leftovers are worth planning on. */
const KEEPS_DAYS = 3

/** Once fresh and twice again is as often as anybody wants one dish. */
const MOST_TIMES = 3

/** 0, 4, 2, 6, 1, 5, 3, 7: however many are taken, they are spread out. */
function spread(indexes: number[]): number[] {
  const bits = Math.ceil(Math.log2(Math.max(2, indexes.length)))
  const rank = (i: number) => {
    let reversed = 0
    for (let bit = 0; bit < bits; bit += 1) reversed |= ((i >> bit) & 1) << (bits - 1 - bit)
    return reversed
  }
  return indexes.map((value, i) => ({ value, at: rank(i) })).sort((a, b) => a.at - b.at).map(({ value }) => value)
}

/** Where each of some leftovers comes from, or null when they cannot all come from somewhere. */
function sourcesFor(cells: MealCell[], leftovers: Set<number>, most: number): Map<number, number> | null {
  const times = new Map<number, number>()
  // Not the same leftovers for lunch and again that night.
  const had = new Set<string>()
  const sources = new Map<number, number>()
  const byDay = cells.map((_, i) => i).sort((a, b) => cells[a].day - cells[b].day)
  for (const i of byDay) {
    if (!leftovers.has(i)) continue
    const [from] = byDay
      .filter((j) => {
        const old = cells[i].day - cells[j].day
        return !leftovers.has(j) && old > 0 && old <= KEEPS_DAYS && (times.get(j) ?? 1) < most &&
          !had.has(`${j}:${cells[i].day}`)
      })
      .sort((a, b) => (times.get(a) ?? 1) - (times.get(b) ?? 1) || cells[b].day - cells[a].day)
    if (from === undefined) return null
    times.set(from, (times.get(from) ?? 1) + 1)
    sources.set(i, from)
    had.add(`${from}:${cells[i].day}`)
  }
  return sources
}

/** The same for meals that share recipes: breakfasts, or lunches and dinners. */
function arrangeGroup(cells: MealCell[], recipes: number): Map<number, number> {
  const indexes = cells.map((_, i) => i)
  // Lunch is the better meal for leftovers.
  const order = [
    ...spread(indexes.filter((i) => cells[i].meal !== 'dinner')),
    ...spread(indexes.filter((i) => cells[i].meal === 'dinner')),
  ]
  let best = new Map<number, number>()
  for (let most = 2; most <= MOST_TIMES; most += 1) {
    const leftovers = new Set<number>()
    let sources = new Map<number, number>()
    for (const i of order) {
      if (cells.length - leftovers.size <= recipes) break
      const next = sourcesFor(cells, new Set([...leftovers, i]), most)
      if (next === null) continue
      leftovers.add(i)
      sources = next
    }
    if (sources.size > best.size) best = sources
    if (cells.length - best.size <= recipes) break
  }
  return best
}

const isBreakfast = (cell: MealCell) => cell.meal === 'breakfast'

/** Fewest recipes that can feed some meals without eating anything too old or too often. */
export function fewestRecipes(cells: MealCell[]): number {
  const fewest = (group: MealCell[]) => group.length - arrangeGroup(group, 0).size
  return fewest(cells.filter(isBreakfast)) + fewest(cells.filter((cell) => !isBreakfast(cell)))
}

/** How many of a week's recipes are for breakfast: their share of the meals. */
export function splitRecipes(cells: MealCell[], recipes: number): { breakfast: number; other: number } {
  const breakfasts = cells.filter(isBreakfast)
  const others = cells.filter((cell) => !isBreakfast(cell))
  if (breakfasts.length === 0) return { breakfast: 0, other: Math.min(recipes, others.length) }
  if (others.length === 0) return { breakfast: Math.min(recipes, breakfasts.length), other: 0 }
  const least = fewestRecipes(breakfasts)
  const most = Math.min(breakfasts.length, recipes - fewestRecipes(others))
  const share = Math.round((recipes * breakfasts.length) / cells.length)
  const breakfast = Math.max(least, Math.min(share, most))
  return { breakfast, other: Math.min(others.length, Math.max(0, recipes - breakfast)) }
}

export interface ShareDish {
  itemId: string
  servings: number | null
  /** More of it can still be made. */
  scales: boolean
}

/**
 * Gives every meal a dish: a new one where it can, and otherwise leftovers from
 * up to three days before. All the meals are breakfasts, or none are. A meal
 * there is nothing for is left out.
 */
export function shareOut(dishes: ShareDish[], cells: MealCell[]): { itemId: string; cell: number }[] {
  if (dishes.length === 0) return []
  const sources = arrangeGroup(cells, dishes.length)
  const eaten = new Map<number, number[]>()
  cells.forEach((_, i) => {
    const from = sources.get(i) ?? i
    eaten.set(from, [...(eaten.get(from) ?? []), i])
  })
  const waiting = [...dishes]
  const take = (again: boolean) => {
    if (!again) return waiting.shift()
    // For more than one meal, whatever makes the most.
    const [best] = waiting
      .filter((dish) => dish.scales && dish.servings !== null)
      .sort((a, b) => b.servings! - a.servings!)
    if (best === undefined) return waiting.shift()
    return waiting.splice(waiting.indexOf(best), 1)[0]
  }
  return [...eaten.entries()]
    .sort(([a, one], [b, other]) =>
      other.length - one.length ||
      Number(cells[b].meal === 'dinner') - Number(cells[a].meal === 'dinner') ||
      cells[a].day - cells[b].day,
    )
    .flatMap(([, meals]) => {
      const dish = take(meals.length > 1)
      return dish === undefined ? [] : meals.map((cell) => ({ itemId: dish.itemId, cell }))
    })
}
