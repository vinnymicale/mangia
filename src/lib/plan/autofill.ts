import { isoDay } from './dates'
import { MACRO_KEYS, type MacroKey, type Macros } from './macros'
import type { Meal } from '@/app/plan/window'

/**
 * How much of a generated week's recipes each person has, and which quick adds
 * go beside them. Pure, so both can be tested without a database.
 */

/** About how much of a day each meal is. A snack takes its share from the rest. */
const MEAL_SHARE: Record<Meal, number> = { breakfast: 0.2, lunch: 0.35, dinner: 0.45, snack: 0.1 }

/** How much of a day some of its meals are. */
function shareOf(meals: Meal[]): number {
  const sum = meals.reduce((total, meal) => total + MEAL_SHARE[meal], 0)
  return meals.includes('snack') ? sum / (1 + MEAL_SHARE.snack) : sum
}

const IMPORTANCE: Record<MacroKey, number> = {
  kcal: 0.3, protein: 0.25, carbs: 0.2, fat: 0.15, fiber: 0.1,
}

/** Going over is worse than falling short, except where more is fine. */
const OVER: Record<MacroKey, number> = { kcal: 2, protein: 0, carbs: 2, fat: 2, fiber: 0 }

/** Within this much of a goal is close. Each bit past it counts for more, so that
 * nobody is spot on for calories and far out on fat. */
const CLOSE = 0.08
const FAR = 2

/** Less improvement than this is not worth another thing to eat. */
const WORTH_ADDING = 0.03

/** Past this it is a second meal, not something on the side. */
const MOST_PER_MEAL: Record<Meal, number> = { breakfast: 3, lunch: 3, dinner: 3, snack: 3 }

/** What is on sale goes first if it helps at least this much as the best there is. */
const SALE_IS_CLOSE = 0.7

/** Each day something was already chosen makes it this much less welcome. */
const AGAIN = 0.8

export interface Side {
  id: string
  /** Where it makes sense: oats are for breakfast, rice is not. */
  meals: Meal[]
  macros: Macros
  /** Something in it is on sale that week. */
  onSale?: boolean
  /** How many days of the week it was already chosen for. */
  used?: number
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
    const miss = off >= 0 ? off : -off * OVER[key]
    sum += IMPORTANCE[key] * (miss + Math.max(0, miss - CLOSE) * FAR)
  }
  return sum
}

/**
 * What to put beside a day's meals to get one person closer to their goals.
 * Each thing at most once a day. A meal nothing is planned for keeps its share
 * of the day, so dinner is not loaded up with what lunch will bring.
 */
export function pickSides(day: DayMeal[], goals: Macros, sides: Side[]): { id: string; meal: Meal }[] {
  return fillDay(day, goals, sides).chosen
}

/** The same, and how far from the goals it leaves the day. */
function fillDay(
  day: DayMeal[],
  goals: Macros,
  sides: Side[],
): { chosen: { id: string; meal: Meal }[]; off: number } {
  const share = shareOf(
    day
      .filter(({ meal, macros, open }) => macros !== null || (open && sides.some((side) => side.meals.includes(meal))))
      .map(({ meal }) => meal),
  )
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
        .filter((entry) => entry.count < MOST_PER_MEAL[entry.meal] && side.meals.includes(entry.meal))
        .sort((a, b) => a.kcal - b.kcal)[0]
    const now = distance(total, goals, share)
    const useful = left
      .flatMap((side) => {
        const meal = roomFor(side)
        if (meal === undefined) return []
        const gain = now - distance(plus(total, side.macros), goals, share)
        return gain < WORTH_ADDING ? [] : [{ side, meal, worth: gain * AGAIN ** (side.used ?? 0) }]
      })
      .sort((a, b) => b.worth - a.worth)
    if (useful.length === 0) break
    const best =
      useful.find(({ side, worth }) => side.onSale && worth >= useful[0].worth * SALE_IS_CLOSE) ??
      useful[0]
    const { side, meal } = best
    left.splice(left.indexOf(side), 1)
    total = plus(total, side.macros)
    meal.kcal += side.macros.kcal ?? 0
    meal.count += 1
    chosen.push({ id: side.id, meal: meal.meal })
  }
  return { chosen, off: distance(total, goals, share) }
}

/** One person's day, and the dishes in it whose portions can still change. */
export interface PortionDay {
  goals: Macros
  /** Everything planned, each generated dish counted as one serving. */
  meals: DayMeal[]
  /** `dish` is the same for everybody eating it at that meal. */
  dishes: { slot: string; dish: string; meal: Meal; macros: Macros }[]
  /** What could be added beside them instead. */
  sides: Side[]
}

/** A different portion is less to buy than another thing, so it wins a near tie. */
const EACH_SIDE = 0.03

/** Portions go up and down by a quarter of a serving. */
export const PORTION_STEP = 0.25
const SMALLEST_PORTION = 0.5
const BIGGEST_PORTION = 3

/** One dish should not be more of a day's calories than this. */
const MOST_OF_A_DAY = 0.55

/** How much closer a portion has to bring somebody for each serving it is off from one. */
const EACH_OFF = 0.01

/** What a serving made and not planned for anybody counts for: enough that a
 * dish is shared out differently rather than half eaten. */
const LEFT_OVER = 0.5

const STEPS_PER_SERVING = 1 / PORTION_STEP
const PORTIONS = Array.from(
  { length: (BIGGEST_PORTION - SMALLEST_PORTION) * STEPS_PER_SERVING + 1 },
  (_, i) => SMALLEST_PORTION + i * PORTION_STEP,
)

/**
 * How many servings each person has of the dishes of one day, by slot. Everyone
 * eating a dish is weighed together, so one can have less of it and another
 * more, in any split that suits them. What they have between them is always
 * whole servings, because that is what gets cooked. `set` is how much of a dish
 * is already spoken for by people whose portions are not being chosen.
 */
export function pickPortions(people: PortionDay[], set = new Map<string, number>()): Map<string, number> {
  const portions = new Map<string, number>(people.flatMap(({ dishes }) => dishes.map(({ slot }) => [slot, 1])))

  /** How far off a person's day is with the portions as they stand. */
  const costOf = ({ goals, meals, dishes, sides }: PortionDay) => {
    const day = meals.map((entry) => {
      const here = dishes.filter((dish) => dish.meal === entry.meal)
      if (entry.macros === null || here.length === 0) return entry
      const macros = { ...entry.macros }
      for (const dish of here) {
        for (const key of MACRO_KEYS) {
          const each = dish.macros[key]
          if (each !== null) macros[key] = (macros[key] ?? 0) + each * (portions.get(dish.slot)! - 1)
        }
      }
      return { ...entry, macros }
    })
    const { chosen, off } = fillDay(day, goals, sides)
    const odd = dishes.reduce((sum, { slot }) => sum + Math.abs(portions.get(slot)! - 1), 0)
    return off + chosen.length * EACH_SIDE + odd * EACH_OFF
  }

  const eaters = people.flatMap((person) => person.dishes.map((dish) => ({ person, dish })))
  const names = [...new Set(eaters.map((eater) => eater.dish.dish))]

  /** Splits one dish as well as it can be with the others as they are. */
  const split = (name: string): boolean => {
    const having = eaters.filter((eater) => eater.dish.dish === name)
    const spoken = Math.round((set.get(name) ?? 0) * STEPS_PER_SERVING)
    // The best way to come to each amount, one person at a time.
    let ways = new Map<number, { cost: number; servings: number[] }>([[spoken, { cost: 0, servings: [] }]])
    for (const { person, dish } of having) {
      const was = portions.get(dish.slot)!
      const kcal = dish.macros.kcal
      const most = person.goals.kcal === null ? Infinity : person.goals.kcal * MOST_OF_A_DAY
      const options = PORTIONS.filter(
        (servings) => servings === 1 || (kcal !== null && (servings < 1 || kcal * servings <= most)),
      ).map((servings) => {
        portions.set(dish.slot, servings)
        return { servings, cost: costOf(person) }
      })
      portions.set(dish.slot, was)
      const next: typeof ways = new Map()
      for (const [amount, way] of ways) {
        for (const { servings, cost } of options) {
          const sum = amount + servings * STEPS_PER_SERVING
          const total = way.cost + cost
          if (total < (next.get(sum)?.cost ?? Infinity)) {
            next.set(sum, { cost: total, servings: [...way.servings, servings] })
          }
        }
      }
      ways = next
    }
    const made = having.length * STEPS_PER_SERVING + spoken
    const [best] = [...ways]
      .filter(([amount]) => amount % STEPS_PER_SERVING === 0)
      .map(([amount, way]) => ({
        ...way,
        cost: way.cost + (Math.max(0, made - amount) / STEPS_PER_SERVING) * LEFT_OVER,
      }))
      .sort((a, b) => a.cost - b.cost)
    if (best === undefined) return false
    let changed = false
    having.forEach(({ dish }, i) => {
      changed ||= portions.get(dish.slot) !== best.servings[i]
      portions.set(dish.slot, best.servings[i])
    })
    return changed
  }

  // Each dish depends on what the others came to, so go round until they settle.
  for (let round = 0; round < 4; round += 1) {
    if (names.filter(split).length === 0) break
  }
  return portions
}

/** Too late today to still plan this meal. */
const OVER_BY: Record<Meal, number> = { breakfast: 10, lunch: 13, dinner: 20, snack: 21 }

export function mealIsOver(date: Date, meal: Meal, today: Date, hour: number): boolean {
  return date < today || (isoDay(date) === isoDay(today) && hour >= OVER_BY[meal])
}
