import type { Meal } from '@/app/plan/window'

/**
 * What a household decides about a week before recipes are chosen for the rest
 * of it: who has a shake at breakfast, the night they eat out. Shapes and rules
 * only, so the dialog can use them too.
 */

/** The one lane of a plan with nobody in the household. */
export const NOBODY = ''

/** Weekdays, 0 for Monday, by member id. */
export type Cells = Record<string, number[]>

export interface PreplanRow {
  /** The plan entry it is already, when it has one. */
  itemId: string | null
  /** The meal it is at now, which the row may be about to change. */
  was: Meal | null
  quickAddId: string | null
  recipeId: string | null
  name: string
  meal: Meal
  cells: Cells
}

/** What the dialog sends back. */
export interface Preplan {
  rows: Omit<PreplanRow, 'was'>[]
  /** Entries taken out, or moved to another meal. */
  removed: { itemId: string; meal: Meal }[]
}

/** A quick add as it was last set, to start the next week from. */
export interface RoutineRow {
  quickAddId: string
  meal: Meal
  cells: Cells
}

const WEEK = [0, 1, 2, 3, 4, 5, 6]

/**
 * Weekdays as a habit. In a week already under way the days gone by say
 * nothing, so they stay as they were last time, or follow the rest.
 */
export function habitOf(cells: Cells, before: Cells | undefined, firstDay: number): Cells {
  const coming = WEEK.filter((day) => day >= firstDay)
  return Object.fromEntries(
    Object.entries(cells).map(([lane, days]) => [
      lane,
      WEEK.filter((day) =>
        day >= firstDay
          ? days.includes(day)
          : before
            ? (before[lane] ?? []).includes(day)
            : coming.length > 0 && coming.every((other) => days.includes(other)),
      ),
    ]),
  )
}

/** The quick adds among a week's rows, to start the next one from. */
export function routineOf(rows: Preplan['rows'], before: RoutineRow[], firstDay: number): RoutineRow[] {
  return rows.flatMap(({ quickAddId, meal, cells }) => {
    if (quickAddId === null) return []
    const last = before.find((row) => row.quickAddId === quickAddId && row.meal === meal)
    return [{ quickAddId, meal, cells: habitOf(cells, last?.cells, firstDay) }]
  })
}
