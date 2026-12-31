import type { PlanWeek } from '@/lib/db/plan'
import { slotKey } from '@/lib/plan/dates'

export interface PrintedEntry {
  name: string
  /** A quick add, which goes beside a dish rather than being one. */
  side: boolean
  /** "Ana ×1.5, Ben", or just "×2" when everyone has the same. Empty for one each. */
  who: string
}

const times = (servings: number) => (servings === 1 ? '' : `×${servings}`)

/**
 * One meal as paper shows it: each dish once, saying who it is for only when
 * that is not everyone.
 */
export function printedMeal(
  week: Pick<PlanWeek, 'slots'>,
  day: Date,
  meal: string,
  members: { id: string; name: string }[],
): PrintedEntry[] {
  const dishes = new Map<string, { name: string; side: boolean; eaters: Map<string | null, number> }>()
  for (const memberId of [null, ...members.map((member) => member.id)]) {
    for (const entry of week.slots[slotKey(day, meal, memberId)] ?? []) {
      const side = entry.kind === 'quick'
      const key = `${side}:${entry.name}`
      const dish = dishes.get(key) ?? { name: entry.name, side, eaters: new Map() }
      dish.eaters.set(memberId, (dish.eaters.get(memberId) ?? 0) + entry.servings)
      dishes.set(key, dish)
    }
  }

  return [...dishes.values()]
    .map(({ name, side, eaters }) => {
      const amounts = [...eaters.values()]
      const everyone = members.every((member) => eaters.has(member.id))
      const same = amounts.every((amount) => amount === amounts[0])
      const nobodys = eaters.size === 1 && eaters.has(null)
      const who =
        nobodys || (everyone && same && !eaters.has(null))
          ? times(amounts[0])
          : [...eaters]
              .map(([id, amount]) =>
                [members.find((member) => member.id === id)?.name ?? 'Unassigned', times(amount)]
                  .filter(Boolean)
                  .join(' '),
              )
              .join(', ')
      return { name, side, who }
    })
    .sort((a, b) => Number(a.side) - Number(b.side))
}
