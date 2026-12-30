import { db } from './client'
import { MEALS, type Meal } from '@/app/plan/window'
import { startOfWeek } from '@/lib/plan/dates'
import { SNACK_IDEAS } from '@/lib/plan/snacks'
import { pickMacros, type Macros } from '@/lib/plan/macros'

export interface QuickAdd extends Macros {
  id: string
  name: string
  /** Always in the house, so never on the shopping list. */
  staple: boolean
  /** What to buy for it, comma separated. Null is its own name. */
  buy: string | null
  /** Meals the week generator may add it to, to reach someone's goals. */
  autoMeals: Meal[]
}

type Input = Macros & { name: string; staple?: boolean; buy?: string | null; autoMeals?: Meal[] }

type Row = Macros & { id: string; name: string; staple: boolean; buy: string | null; autoMeals: string }

const toQuickAdd = (row: Row): QuickAdd => ({
  id: row.id,
  name: row.name,
  staple: row.staple,
  buy: row.buy,
  autoMeals: MEALS.filter((meal) => row.autoMeals.split(',').includes(meal)),
  ...pickMacros(row),
})

const toData = ({ autoMeals, ...input }: Input) => ({
  ...input,
  ...(autoMeals === undefined ? {} : { autoMeals: autoMeals.join(',') }),
})

export async function listQuickAdds(): Promise<QuickAdd[]> {
  const rows = await db.quickAdd.findMany({
    where: { archivedAt: null },
    orderBy: { createdAt: 'asc' },
  })
  return rows.map(toQuickAdd)
}

export async function createQuickAdd(input: Input): Promise<QuickAdd> {
  return toQuickAdd(await db.quickAdd.create({ data: toData(input) }))
}

/** Adds the snack ideas not there yet, by name, and returns how many that was. */
export async function addSnackIdeas(): Promise<number> {
  const have = new Set(
    (await db.quickAdd.findMany({ where: { archivedAt: null }, select: { name: true } })).map((row) =>
      row.name.trim().toLowerCase(),
    ),
  )
  const fresh = SNACK_IDEAS.filter((idea) => !have.has(idea.name.toLowerCase()))
  await db.quickAdd.createMany({ data: fresh.map((idea) => ({ ...idea, autoMeals: 'snack' })) })
  return fresh.length
}

/** Null when it is gone. Days it is already planned on follow the change. */
export async function updateQuickAdd(id: string, input: Input): Promise<QuickAdd | null> {
  const { count } = await db.quickAdd.updateMany({ where: { id, archivedAt: null }, data: toData(input) })
  return count === 0 ? null : toQuickAdd(await db.quickAdd.findUniqueOrThrow({ where: { id } }))
}

/** Takes it off the list and leaves the days it is planned on alone. */
export async function deleteQuickAdd(id: string): Promise<void> {
  await db.quickAdd.updateMany({ where: { id, archivedAt: null }, data: { archivedAt: new Date() } })
}

/**
 * The plan entry that stands for a quick add in the week holding `date`, made
 * the first time it is needed. Null when the quick add is gone.
 */
export async function quickAddItem(quickAddId: string, date: Date): Promise<string | null> {
  const quickAdd = await db.quickAdd.findUnique({ where: { id: quickAddId } })
  if (quickAdd === null || quickAdd.archivedAt !== null) return null
  const weekStart = startOfWeek(date)
  const item = await db.planItem.upsert({
    where: { weekStart_quickAddId: { weekStart, quickAddId } },
    create: { weekStart, quickAddId, name: quickAdd.name, kind: 'quick', source: 'manual' },
    update: {},
    select: { id: true },
  })
  return item.id
}
