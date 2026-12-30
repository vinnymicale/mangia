/**
 * How a row in the week's list reads, given its servings and what has been
 * planned against it. Pure and in its own module so the rules are testable
 * without rendering the board, and so the board has no branching logic of its
 * own beyond choosing classes.
 */

/** The most pips worth drawing. Past this the meter is text only. */
export const MAX_PIPS = 8

export type PoolRowStatus =
  /** Servings is null: the cook never said, so this never greys out. */
  | 'untracked'
  /** Room left in the week. */
  | 'open'
  /** Every serving is on the calendar. */
  | 'planned'
  /** More slots than servings. A warning, not a dimming. */
  | 'over'

export interface PoolRowState {
  status: PoolRowStatus
  /** Servings still unplanned, part servings included. Zero when fully or over-planned. */
  left: number
  /** Slots beyond the serving count. Zero unless over-planned. */
  over: number
  /** The meter line. */
  text: string
  /** Pips to draw: filled then empty. Empty when the meter is text only. */
  pips: { filled: number; empty: number }
  /** Whether the row sorts under the "All planned" rule. */
  dimmed: boolean
}

/**
 * `servings` is this week's count for the item and `used` the servings on its
 * days, which can be part servings. Both are taken as given: a negative or fractional count is the
 * database's problem, not this function's, so only the null case branches.
 */
export function poolRowState(item: {
  servings: number | null
  servingsUsed: number
}): PoolRowState {
  const used = Math.max(0, item.servingsUsed)

  if (item.servings === null) {
    return {
      status: 'untracked',
      left: 0,
      over: 0,
      // Still worth saying how many times it is on the calendar; there is
      // just no total to count it against.
      text: used === 0 ? 'Not planned yet' : `Planned ${used}×`,
      pips: { filled: 0, empty: 0 },
      dimmed: false,
    }
  }

  const total = item.servings
  const left = Math.max(0, total - used)
  const over = Math.max(0, used - total)

  const status: PoolRowStatus = over > 0 ? 'over' : left === 0 ? 'planned' : 'open'
  const text =
    status === 'over' ? `${over} over` : status === 'planned' ? 'All planned' : `${left} of ${total} left`

  // Over-planned draws the extra pips too, so the row shows what it is: more
  // meals than servings. Both counts stop at the cap.
  const drawn = Math.max(total, used)
  const pips =
    drawn > MAX_PIPS
      ? { filled: 0, empty: 0 }
      : { filled: Math.ceil(used), empty: Math.max(0, Math.floor(total - used)) }

  return { status, left, over, text, pips, dimmed: status === 'planned' }
}

/** Whether an item takes part in servings at all. Groceries never do. */
export function isPlannable(kind: string): boolean {
  return kind !== 'grocery'
}

/**
 * The week's list, fully planned rows last.
 *
 * A stable partition rather than a sort: rows keep the order they arrived in
 * (kind, then sortOrder) within each half, so planning something does not
 * reshuffle the list -- it only drops that one row to the bottom. Over-planned
 * rows stay in the top half, because they still need attention.
 */
export function sortPoolRows<T extends { servings: number | null; servingsUsed: number }>(
  items: T[],
): T[] {
  const open: T[] = []
  const planned: T[] = []
  for (const item of items) {
    if (poolRowState(item).dimmed) planned.push(item)
    else open.push(item)
  }
  return [...open, ...planned]
}

/**
 * How many of the week's places a recipe fills. Made twice over it is two
 * nights' food, one of them leftovers. A few extra portions are not a night.
 */
export const placesFilled = (times: number) => Math.max(1, Math.floor(times))
