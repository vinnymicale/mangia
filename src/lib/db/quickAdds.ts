import { db } from './client'
import { startOfWeek } from '@/lib/plan/dates'
import { pickMacros, type Macros } from '@/lib/plan/macros'

export interface QuickAdd extends Macros {
  id: string
  name: string
}

type Input = Macros & { name: string }

const toQuickAdd = (row: Input & { id: string }): QuickAdd => ({
  id: row.id,
  name: row.name,
  ...pickMacros(row),
})

export async function listQuickAdds(): Promise<QuickAdd[]> {
  const rows = await db.quickAdd.findMany({
    where: { archivedAt: null },
    orderBy: { createdAt: 'asc' },
  })
  return rows.map(toQuickAdd)
}

export async function createQuickAdd(input: Input): Promise<QuickAdd> {
  return toQuickAdd(await db.quickAdd.create({ data: input }))
}

/** Null when it is gone. Days it is already planned on follow the change. */
export async function updateQuickAdd(id: string, input: Input): Promise<QuickAdd | null> {
  const { count } = await db.quickAdd.updateMany({ where: { id, archivedAt: null }, data: input })
  return count === 0 ? null : { id, ...input }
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
