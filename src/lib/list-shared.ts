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
export const UNPLACED = 'Other'

/** More of one recipe than anybody means to cook. */
export const MAX_TIMES = 20

/**
 * Groups lines by section in walking order, each keeping the order given.
 * `everySection` includes the empty ones, as places to move a line to.
 */
export function groupByAisle<T extends { category: string | null }>(
  rows: T[],
  everySection = false,
): [string, T[]][] {
  const groups = new Map<string, T[]>(
    everySection ? [...CATEGORIES, UNPLACED].map((name) => [name, []]) : [],
  )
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

export interface Movable {
  id: string
  name: string
  category: string | null
  aisleOrder: number | null
}

/** Dragged lines first, as they were left; the rest follow in the order added. */
export function inAisleOrder<T extends { aisleOrder: number | null }>(rows: T[]): T[] {
  const rank = (row: T) => row.aisleOrder ?? Number.MAX_SAFE_INTEGER
  return [...rows].sort((a, b) => rank(a) - rank(b))
}

/**
 * Moves a line to just after another, or to the front when `afterId` is null.
 * Takes and returns lines in the order they were added.
 *
 * With an `aisle` it is the aisle view being arranged: the line goes to that
 * section, along with any other line for the same thing, and the order as added
 * is left alone. The browser and the server both use this, so they agree.
 */
export function moveLine<T extends Movable>(
  rows: T[],
  id: string,
  afterId: string | null,
  aisle: string | null,
): T[] {
  const line = rows.find((row) => row.id === id)
  if (line === undefined || afterId === id) return rows
  if (aisle === null) return placeAfter(rows, line, afterId, () => true)

  const key = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ')
  const placed = rows.map((row) =>
    key(row.name) === key(line.name) ? { ...row, category: aisle } : row,
  )
  const ordered = placeAfter(
    inAisleOrder(placed),
    line,
    afterId,
    (row) => (row.category ?? UNPLACED) === aisle,
  )
  const rank = new Map(ordered.map((row, index) => [row.id, index]))
  return placed.map((row) => ({ ...row, aisleOrder: rank.get(row.id)! }))
}

function placeAfter<T extends { id: string }>(
  rows: T[],
  line: T,
  afterId: string | null,
  inSection: (row: T) => boolean,
): T[] {
  const rest = rows.filter((row) => row.id !== line.id)
  const at =
    afterId === null
      ? rest.findIndex(inSection)
      : rest.findIndex((row) => row.id === afterId) + 1
  return at === -1 ? [...rest, line] : [...rest.slice(0, at), line, ...rest.slice(at)]
}
