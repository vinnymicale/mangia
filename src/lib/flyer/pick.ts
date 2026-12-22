import { startOfWeek } from '@/lib/plan/dates'

const DAY_MS = 86_400_000

interface Dates {
  startsOn: Date
  endsOn: Date
}

export type FlyerStatus = 'current' | 'expired' | 'ends-before-week'

/**
 * How a flyer sits against the week being shopped for. Market Basket flyers
 * run Sunday to Saturday, sometimes for two weeks, and Mangia weeks start on
 * Monday, so this compares ranges and never assumes they line up.
 */
export function flyerStatus(flyer: Dates, weekStart: Date, today: Date): FlyerStatus {
  if (flyer.endsOn < today) return 'expired'
  return flyer.endsOn < startOfWeek(weekStart) ? 'ends-before-week' : 'current'
}

/**
 * The flyer to shop a week from: one that has not expired, then one that
 * covers some of the week, then one already running, then the newest.
 */
export function pickFlyer<T extends Dates>(flyers: T[], weekStart: Date, today: Date): T | null {
  const start = startOfWeek(weekStart)
  const end = new Date(start.getTime() + 6 * DAY_MS)
  const rank = (flyer: T) => {
    const live = flyer.endsOn >= today
    const covers = flyer.startsOn <= end && flyer.endsOn >= start
    // Last, so next week's flyer wins for next week but not before it starts.
    const running = live && flyer.startsOn <= today
    return (live ? 4 : 0) + (covers ? 2 : 0) + (running ? 1 : 0)
  }
  return (
    [...flyers].sort(
      (a, b) => rank(b) - rank(a) || b.startsOn.getTime() - a.startsOn.getTime(),
    )[0] ?? null
  )
}
