import { isoDay } from './dates'
import { MACRO_KEYS, type MacroKey, type Macros } from './macros'
import type { Meal } from '@/app/plan/window'

/**
 * Where a generated week's recipes go, and which quick adds go beside them.
 * Pure, so both can be tested without a database.
 */

/** One meal on one day, and whose places in it are still empty. */
export interface OpenMeal {
  date: Date
  meal: Meal
  /** Null is the one lane of a plan with nobody in the household. */
  lanes: (string | null)[]
}

export interface Dish {
  itemId: string
  /** How many people it feeds, once each. Null is one meal for everybody. */
  servings: number | null
  breakfast: boolean
}

export interface Placement {
  itemId: string
  date: Date
  meal: Meal
  memberId: string | null
}

const DAY_MS = 86_400_000

/**
 * Every dish gets one meal, dinners first and then lunches. What a bigger one
 * has left over goes to the lunches and dinners soonest after it. A meal only
 * some people have free is used last. What does not fit stays unplaced.
 */
export function placeDishes(dishes: Dish[], open: OpenMeal[]): Placement[] {
  const everyone = Math.max(1, ...open.map((cell) => cell.lanes.length))
  const free = open
    .filter((cell) => cell.lanes.length > 0)
    .sort((a, b) => a.date.getTime() - b.date.getTime())
  const placed: Placement[] = []

  const take = (cell: OpenMeal, dish: Dish, servings: number) => {
    free.splice(free.indexOf(cell), 1)
    const lanes = cell.lanes.slice(0, servings)
    for (const memberId of lanes) {
      placed.push({ itemId: dish.itemId, date: cell.date, meal: cell.meal, memberId })
    }
    return lanes.length
  }
  const first = (meals: Meal[]) => {
    for (const whole of [true, false]) {
      for (const meal of meals) {
        const cell = free.find(
          (other) => other.meal === meal && (other.lanes.length === everyone) === whole,
        )
        if (cell !== undefined) return cell
      }
    }
  }

  // The big ones early, so there are days left to finish them on.
  const portions = (dish: Dish) => dish.servings ?? everyone
  const leftovers: { dish: Dish; after: Date; servings: number }[] = []
  for (const dish of [...dishes].sort((a, b) => portions(b) - portions(a))) {
    const cell = first(dish.breakfast ? ['breakfast'] : ['dinner', 'lunch'])
    if (cell === undefined) continue
    const left = portions(dish) - take(cell, dish, portions(dish))
    if (left > 0) leftovers.push({ dish, after: cell.date, servings: left })
  }

  for (const { dish, after, servings } of leftovers) {
    let left = servings
    while (left > 0) {
      const cell = free.find(
        (other) =>
          other.date > after &&
          other.date.getTime() - after.getTime() <= KEEPS_DAYS * DAY_MS &&
          (other.meal === 'breakfast') === dish.breakfast &&
          // Half a meal's worth is a snack for somebody, not a plan.
          other.lanes.length <= left,
      )
      if (cell === undefined) break
      left -= take(cell, dish, left)
    }
  }
  return placed
}

/** How long leftovers are worth planning on. */
const KEEPS_DAYS = 3

/** About how much of a day each meal is, for the ones nothing is planned for. */
const MEAL_SHARE: Record<Meal, number> = { breakfast: 0.2, lunch: 0.35, dinner: 0.45 }

const IMPORTANCE: Record<MacroKey, number> = {
  kcal: 0.3, protein: 0.3, carbs: 0.2, fat: 0.1, fiber: 0.1,
}

/** Going over is worse than falling short, except where more is fine. */
const OVER: Record<MacroKey, number> = { kcal: 2, protein: 0, carbs: 2, fat: 2, fiber: 0 }

/** Less improvement than this is not worth another thing to eat. */
const WORTH_ADDING = 0.01

/** Past this it is a second meal, not something on the side. */
const MOST_PER_MEAL = 3

export interface Side {
  id: string
  /** Where it makes sense: oats are for breakfast, rice is not. */
  meals: Meal[]
  macros: Macros
}

export interface DayMeal {
  meal: Meal
  /** Null when nothing is planned, or nothing about it is known. */
  macros: Macros | null
  /** Something may be added beside what is here. */
  open: boolean
}

function distance(total: Record<MacroKey, number>, goals: Macros, share: number): number {
  let sum = 0
  for (const key of MACRO_KEYS) {
    const goal = goals[key]
    if (goal === null || goal === 0) continue
    const off = (goal * share - total[key]) / goal
    sum += IMPORTANCE[key] * (off >= 0 ? off : -off * OVER[key])
  }
  return sum
}

/**
 * What to put beside a day's meals to get one person closer to their goals.
 * Each thing at most once a day. A meal nothing is planned for keeps its share
 * of the day, so dinner is not loaded up with what lunch will bring.
 */
export function pickSides(day: DayMeal[], goals: Macros, sides: Side[]): { id: string; meal: Meal }[] {
  const share = day.reduce((sum, { meal, macros, open }) => {
    const counts = macros !== null || (open && sides.some((side) => side.meals.includes(meal)))
    return sum + (counts ? MEAL_SHARE[meal] : 0)
  }, 0)
  const amounts = (macros: Macros | null) =>
    Object.fromEntries(MACRO_KEYS.map((key) => [key, macros?.[key] ?? 0])) as Record<MacroKey, number>
  const plus = (a: Record<MacroKey, number>, b: Macros) =>
    Object.fromEntries(MACRO_KEYS.map((key) => [key, a[key] + (b[key] ?? 0)])) as Record<MacroKey, number>

  const meals = day
    .filter((entry) => entry.open)
    .map((entry) => ({ meal: entry.meal, kcal: entry.macros?.kcal ?? 0, count: 0 }))
  let total = day.reduce((sum, { macros }) => (macros === null ? sum : plus(sum, macros)), amounts(null))
  // Without calories it could push a day over with nobody the wiser.
  const left = sides.filter((side) => side.macros.kcal !== null)
  const chosen: { id: string; meal: Meal }[] = []

  for (;;) {
    const roomFor = (side: Side) =>
      meals
        .filter((entry) => entry.count < MOST_PER_MEAL && side.meals.includes(entry.meal))
        .sort((a, b) => a.kcal - b.kcal)[0]
    const now = distance(total, goals, share)
    const best = left
      .flatMap((side) => {
        const meal = roomFor(side)
        return meal ? [{ side, meal, gain: now - distance(plus(total, side.macros), goals, share) }] : []
      })
      .sort((a, b) => b.gain - a.gain)[0]
    if (best === undefined || best.gain < WORTH_ADDING) break
    const { side, meal } = best
    left.splice(left.indexOf(side), 1)
    total = plus(total, side.macros)
    meal.kcal += side.macros.kcal ?? 0
    meal.count += 1
    chosen.push({ id: side.id, meal: meal.meal })
  }
  return chosen
}

/** Too late today to still plan this meal. */
const OVER_BY: Record<Meal, number> = { breakfast: 10, lunch: 13, dinner: 20 }

export function mealIsOver(date: Date, meal: Meal, today: Date, hour: number): boolean {
  return date < today || (isoDay(date) === isoDay(today) && hour >= OVER_BY[meal])
}
