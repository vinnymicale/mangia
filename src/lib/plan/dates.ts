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

/**
 * The day it is where the server runs, as UTC midnight. Planner weeks can
 * live with the UTC day, but a sale that ends on Saturday has to last through
 * Saturday evening, when it is already Sunday in UTC.
 */
export function calendarDay(now: Date): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
}

/** "2026-12-21" as UTC midnight, or null for anything that is not a real day. */
export function parseIsoDay(text: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null
  const date = new Date(`${text}T00:00:00Z`)
  // 2026-02-30 is well formed and is not a day.
  return !Number.isNaN(date.getTime()) && isoDay(date) === text ? date : null
}

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10)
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

const MONTH_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** "Dec 21", for a day kept as UTC midnight. */
export function monthDay(date: Date): string {
  return MONTH_DAY.format(date)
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
 * The key a day-meal-lane triple is stored under in a week's slot map. It
 * lives here, not with the plan queries, because the board renders it in the
 * browser and nothing client-side may reach the database module.
 *
 * The member is part of the key rather than a nested map: a lane is the unit
 * the board looks up, and `undefined` and `null` both mean the unassigned
 * lane so a caller that has no member to pass reads the same slots it did
 * before members existed.
 */
export function slotKey(
  date: Date,
  meal: string,
  memberId?: string | null,
): string {
  const day = startOfDayUtc(date).toISOString().slice(0, 10)
  return `${day}:${meal}:${memberId ?? 'none'}`
}

/** The key one person's whole day is stored under. */
export function laneKey(date: Date, memberId?: string | null): string {
  return `${isoDay(startOfDayUtc(date))}:${memberId ?? 'none'}`
}

/**
 * How a week reads relative to the one containing `today`: "This week",
 * "Next week", "Last week", or null for anything further out, where a
 * relative name stops being easier than the date.
 *
 * Past "in 2 weeks" the phrase is harder to place than "Week of Dec 21", so
 * the heading keeps the date and drops the label rather than counting up.
 */
export function weekLabel(weekStart: Date, today: Date): string | null {
  const start = startOfWeek(weekStart).getTime()
  const current = startOfWeek(today).getTime()
  // Whole weeks apart: both operands are Monday UTC midnight, so this is
  // exact -- no DST drift to round away.
  const weeks = Math.round((start - current) / (7 * DAY_MS))

  if (weeks === 0) return 'This week'
  if (weeks === 1) return 'Next week'
  if (weeks === -1) return 'Last week'
  return null
}
