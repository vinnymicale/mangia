/**
 * Week and day arithmetic for the planner. The page and the Hungryroot
 * import both have to agree on what day a date is, so every date the planner
 * stores is UTC midnight and every helper here produces one.
 */

const DAY_MS = 86_400_000

/** The UTC midnight at the start of the day containing `date`. */
export function startOfDayUtc(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  )
}

/** The Monday at or before `date`, at UTC midnight. */
export function startOfWeek(date: Date): Date {
  const day = startOfDayUtc(date)
  // getUTCDay is 0 for Sunday, so shift the week to start on Monday.
  const offset = (day.getUTCDay() + 6) % 7
  return new Date(day.getTime() - offset * DAY_MS)
}

/** `weeks` Monday starts, beginning with the week containing `from`. */
export function weekStartsBetween(from: Date, weeks: number): Date[] {
  const first = startOfWeek(from)
  return Array.from(
    { length: Math.max(0, weeks) },
    (_, i) => new Date(first.getTime() + i * 7 * DAY_MS),
  )
}

/** The seven UTC-midnight days of the week starting at `weekStart`. */
export function daysOfWeek(weekStart: Date): Date[] {
  const start = startOfDayUtc(weekStart)
  return Array.from(
    { length: 7 },
    (_, i) => new Date(start.getTime() + i * DAY_MS),
  )
}

/**
 * The key a day-and-meal pair is stored under in a week's slot map. It lives
 * here, not with the plan queries, because the board renders it in the browser
 * and nothing client-side may reach the database module.
 */
export function slotKey(date: Date, meal: string): string {
  return `${startOfDayUtc(date).toISOString().slice(0, 10)}:${meal}`
}
