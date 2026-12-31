import { startOfWeek } from '@/lib/plan/dates'

export interface PlanWindow {
  from: Date
  weeks: number
}

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'] as const

export type Meal = (typeof MEALS)[number]

const MIN_WEEKS = 1
const MAX_WEEKS = 12
const DEFAULT_WEEKS = 1

/**
 * The window lives in the URL, so a typo must not take the page down: every
 * bad value clamps or falls back to the default rather than throwing.
 */
export function parsePlanWindow(
  params: { from?: string; weeks?: string },
  today: Date,
): PlanWindow {
  let from = startOfWeek(today)
  if (params.from) {
    const parsed = new Date(`${params.from}T00:00:00Z`)
    if (!Number.isNaN(parsed.getTime())) from = startOfWeek(parsed)
  }

  let weeks = DEFAULT_WEEKS
  if (params.weeks) {
    // Number('') is 0, so an absent value has to be ruled out above; and
    // Number.isInteger rejects '2.7' where parseInt would silently accept it.
    const n = Number(params.weeks)
    if (Number.isInteger(n)) weeks = Math.min(MAX_WEEKS, Math.max(MIN_WEEKS, n))
  }

  return { from, weeks }
}

export function planHref(window: PlanWindow): string {
  return `/plan?from=${window.from.toISOString().slice(0, 10)}&weeks=${window.weeks}`
}
