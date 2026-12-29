import { MACRO_KEYS, type MacroKey, type Macros } from './macros'

/**
 * Daily goals: how a day compares with them, and how well one recipe helps
 * towards them. Pure, so both can be tested without a database.
 */

/** Within this much of a goal is on it. The totals are estimates anyway. */
const TOLERANCE = 0.1

/** Having more of these than planned is no problem. */
const MORE_IS_FINE: ReadonlySet<MacroKey> = new Set(['protein', 'fiber'])

export interface GoalProgress {
  key: MacroKey
  total: number
  goal: number
  status: 'under' | 'on' | 'over'
  /** "280 left", "on target", "11 g over" */
  text: string
  /** Over on something worth limiting. */
  warn: boolean
}

export const hasGoals = (goals: Macros) => MACRO_KEYS.some((key) => goals[key] !== null)

/** One entry per goal that is set. A total nobody knows counts as nothing yet. */
export function compareToGoals(totals: Macros | null, goals: Macros): GoalProgress[] {
  return MACRO_KEYS.flatMap((key): GoalProgress[] => {
    const goal = goals[key]
    if (goal === null) return []
    const total = totals?.[key] ?? 0
    const status =
      Math.abs(total - goal) <= goal * TOLERANCE ? 'on' : total < goal ? 'under' : 'over'
    const amount = Math.round(Math.abs(total - goal)).toLocaleString('en-US')
    const text =
      status === 'on'
        ? 'on target'
        : `${amount}${key === 'kcal' ? '' : ' g'} ${status === 'under' ? 'left' : 'over'}`
    return [{ key, total, goal, status, text, warn: status === 'over' && !MORE_IS_FINE.has(key) }]
  })
}

/** Someone to choose recipes for. */
export interface GoalPerson {
  name: string
  goals: Macros
  /** What their planned quick adds, such as a shake, already bring to a day. */
  daily: Macros
}

/**
 * The share of a day one serving should bring. Lunch and dinner carry most of
 * the protein and fat, so those are near half. Carbs and calories are easy to
 * add on the side, with rice or fruit, so theirs are only upper limits.
 */
const SHARE: Record<MacroKey, number> = {
  kcal: 0.4,
  protein: 0.42,
  carbs: 0.4,
  fat: 0.42,
  fiber: 0.35,
}

const IMPORTANCE: Record<MacroKey, number> = {
  kcal: 0.2,
  protein: 0.35,
  carbs: 0.1,
  fat: 0.25,
  fiber: 0.1,
}

/** Below half its share of calories, a dish is more of a side. */
const SMALL = 0.5

/** Quick adds never take away more than this much of a goal. */
const MOST_FROM_QUICK_ADDS = 0.75

/** How far what is already picked can move what the next one should bring. */
const CORRECTION = 0.4

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

function shareOf(person: GoalPerson, key: MacroKey, picked: Macros[]): number | null {
  const goal = person.goals[key]
  if (goal === null) return null
  const left = Math.max(goal - (person.daily[key] ?? 0), goal * (1 - MOST_FROM_QUICK_ADDS))
  const share = left * SHARE[key]
  const known = picked.flatMap((macros) => macros[key] ?? [])
  if (known.length === 0) return share
  const average = known.reduce((sum, value) => sum + value, 0) / known.length
  return clamp(share + (share - average), share * (1 - CORRECTION), share * (1 + CORRECTION))
}

function shortfall(key: MacroKey, value: number, share: number): number {
  const under = (share - value) / share
  if (MORE_IS_FINE.has(key)) return clamp(under, 0, 1)
  if (key === 'kcal' && under > SMALL) return clamp((under - SMALL) / SMALL, 0, 1)
  return clamp(-under, 0, 1)
}

/**
 * 0 to 1: how well one serving suits a person's goals, given one serving of
 * each thing already picked. Null when there is nothing to compare.
 */
export function goalFit(serving: Macros, person: GoalPerson, picked: Macros[] = []): number | null {
  let weight = 0
  let lost = 0
  for (const key of MACRO_KEYS) {
    const share = shareOf(person, key, picked)
    const value = serving[key]
    if (share === null || value === null) continue
    weight += IMPORTANCE[key]
    lost += IMPORTANCE[key] * shortfall(key, value, share)
  }
  return weight === 0 ? null : 1 - lost / weight
}

/** Everybody eats the same dish, so it is only as good as it is for them all. */
export function averageFit(serving: Macros, people: GoalPerson[], picked: Macros[] = []): number | null {
  const fits = people.flatMap((person) => goalFit(serving, person, picked) ?? [])
  return fits.length === 0 ? null : fits.reduce((sum, fit) => sum + fit, 0) / fits.length
}
