/**
 * The parts of the shopping list the browser needs. Apart from the database
 * code for the same reason as `household-shared`.
 */

/** Sections of the store, in the order it is usually walked. */
export const CATEGORIES = [
  'Produce',
  'Meat & Seafood',
  'Dairy & Eggs',
  'Bakery',
  'Pantry',
  'Spices',
  'Frozen',
  'Drinks',
  'Household',
] as const

export type Category = (typeof CATEGORIES)[number]

/** As added is the default; aisle groups by where things are in the store. */
export type ListView = 'added' | 'aisle'

export const toListView = (raw: string | undefined): ListView => (raw === 'aisle' ? 'aisle' : 'added')

/** Whatever no section claims, at the end of the walk. */
const UNPLACED = 'Other'

/** Groups lines by section in walking order, each in the order it was added. */
export function groupByAisle<T extends { category: string | null }>(rows: T[]): [string, T[]][] {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const key = row.category ?? UNPLACED
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  const place = (name: string) => {
    const at = (CATEGORIES as readonly string[]).indexOf(name)
    return at === -1 ? CATEGORIES.length : at
  }
  return [...groups].sort(([a], [b]) => place(a) - place(b))
}
