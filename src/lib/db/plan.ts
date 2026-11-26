import { db } from './client'
import { startOfDayUtc, startOfWeek, weekStartsBetween } from '@/lib/plan/dates'
import type { ImportItem } from '@/lib/hungryroot/parse'

export interface PoolItem {
  id: string
  name: string
  kind: string
  source: string
  recipeId: string | null
  quantity: number | null
  sortOrder: number
}

export interface SlotEntry {
  id: string
  itemId: string
  name: string
  kind: string
  sortOrder: number
}

export interface PlanWeek {
  weekStart: Date
  pool: PoolItem[]
  slots: Record<string, SlotEntry[]>
}

const DAY_MS = 86_400_000

// Pools read the way the cook thinks: recipes first, then meals, then the
// loose groceries, then whatever was typed by hand.
const KIND_ORDER = ['recipe', 'meal', 'grocery', 'manual']

function kindRank(kind: string): number {
  const i = KIND_ORDER.indexOf(kind)
  return i === -1 ? KIND_ORDER.length : i
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function slotKey(date: Date, meal: string): string {
  return `${isoDate(startOfDayUtc(date))}:${meal}`
}

type ItemRow = {
  id: string
  name: string
  kind: string
  source: string
  recipeId: string | null
  quantity: number | null
  sortOrder: number
  recipe: { title: string } | null
}

function toPoolItem(row: ItemRow): PoolItem {
  return {
    id: row.id,
    // A pointer, never a copy: show the live recipe title when there is one.
    name: row.recipe?.title ?? row.name,
    kind: row.kind,
    source: row.source,
    recipeId: row.recipeId,
    quantity: row.quantity,
    sortOrder: row.sortOrder,
  }
}

/**
 * Two queries for the whole window, grouped in memory — not one query per week.
 */
export async function listPlanWeeks(from: Date, weeks: number): Promise<PlanWeek[]> {
  const starts = weekStartsBetween(from, weeks)
  const first = starts[0]
  const end = new Date(starts[starts.length - 1].getTime() + 7 * DAY_MS)

  const [items, slots] = await Promise.all([
    db.planItem.findMany({
      where: { weekStart: { in: starts } },
      include: { recipe: { select: { title: true } } },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    }),
    db.planSlot.findMany({
      where: { date: { gte: first, lt: end } },
      include: { item: { include: { recipe: { select: { title: true } } } } },
      orderBy: { sortOrder: 'asc' },
    }),
  ])

  return starts.map((weekStart) => {
    const pool = items
      .filter((i) => i.weekStart.getTime() === weekStart.getTime())
      .map(toPoolItem)
      .sort((a, b) => kindRank(a.kind) - kindRank(b.kind))

    const weekEnd = new Date(weekStart.getTime() + 7 * DAY_MS)
    const grouped: Record<string, SlotEntry[]> = {}
    for (const slot of slots) {
      if (slot.date < weekStart || slot.date >= weekEnd) continue
      const key = slotKey(slot.date, slot.meal)
      ;(grouped[key] ??= []).push({
        id: slot.id,
        itemId: slot.itemId,
        name: slot.item.recipe?.title ?? slot.item.name,
        kind: slot.item.kind,
        sortOrder: slot.sortOrder,
      })
    }

    return { weekStart, pool, slots: grouped }
  })
}

export async function createPlanItem(input: {
  weekStart: Date
  name: string
  kind: string
  source: string
  recipeId?: string | null
  quantity?: number | null
}): Promise<PoolItem> {
  const row = await db.planItem.create({
    data: {
      weekStart: startOfWeek(input.weekStart),
      name: input.name,
      kind: input.kind,
      source: input.source,
      recipeId: input.recipeId ?? null,
      quantity: input.quantity ?? null,
    },
    include: { recipe: { select: { title: true } } },
  })
  return toPoolItem(row)
}

export async function deletePlanItem(id: string): Promise<void> {
  await db.planItem.delete({ where: { id } })
}

export async function assignSlot(input: {
  itemId: string
  date: Date
  meal: string
}): Promise<SlotEntry> {
  const date = startOfDayUtc(input.date)
  const last = await db.planSlot.findFirst({
    where: { date, meal: input.meal },
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true },
  })
  const slot = await db.planSlot.create({
    data: {
      date,
      meal: input.meal,
      itemId: input.itemId,
      sortOrder: (last?.sortOrder ?? -1) + 1,
    },
    include: { item: { include: { recipe: { select: { title: true } } } } },
  })
  return {
    id: slot.id,
    itemId: slot.itemId,
    name: slot.item.recipe?.title ?? slot.item.name,
    kind: slot.item.kind,
    sortOrder: slot.sortOrder,
  }
}

export async function moveSlot(
  id: string,
  to: { date: Date; meal: string },
): Promise<SlotEntry> {
  const date = startOfDayUtc(to.date)
  const last = await db.planSlot.findFirst({
    where: { date, meal: to.meal, id: { not: id } },
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true },
  })
  const slot = await db.planSlot.update({
    where: { id },
    data: { date, meal: to.meal, sortOrder: (last?.sortOrder ?? -1) + 1 },
    include: { item: { include: { recipe: { select: { title: true } } } } },
  })
  return {
    id: slot.id,
    itemId: slot.itemId,
    name: slot.item.recipe?.title ?? slot.item.name,
    kind: slot.item.kind,
    sortOrder: slot.sortOrder,
  }
}

export async function deleteSlot(id: string): Promise<void> {
  await db.planSlot.delete({ where: { id } })
}

export async function clearDay(date: Date): Promise<number> {
  const { count } = await db.planSlot.deleteMany({
    where: { date: startOfDayUtc(date) },
  })
  return count
}

export async function clearWindow(from: Date, weeks: number): Promise<number> {
  const starts = weekStartsBetween(from, weeks)
  const end = new Date(starts[starts.length - 1].getTime() + 7 * DAY_MS)
  const { count } = await db.planSlot.deleteMany({
    where: { date: { gte: starts[0], lt: end } },
  })
  return count
}

/**
 * Re-importing a week updates quantities instead of duplicating names. There
 * is no unique index to upsert against, so each name is a read-then-write
 * inside one transaction, and hand-typed items are left alone by scoping the
 * match to source: 'hungryroot'.
 */
export async function importPlanItems(
  weekStart: Date,
  items: ImportItem[],
): Promise<{ created: number; updated: number }> {
  const week = startOfWeek(weekStart)
  // Last quantity wins for a name repeated inside one payload.
  const deduped = new Map<string, ImportItem>()
  for (const item of items) deduped.set(item.name, item)

  let created = 0
  let updated = 0
  await db.$transaction(async (tx) => {
    for (const item of deduped.values()) {
      const existing = await tx.planItem.findFirst({
        where: { weekStart: week, name: item.name, source: 'hungryroot' },
        select: { id: true },
      })
      if (existing) {
        await tx.planItem.update({
          where: { id: existing.id },
          data: { quantity: item.quantity, kind: item.kind },
        })
        updated += 1
      } else {
        await tx.planItem.create({
          data: {
            weekStart: week,
            name: item.name,
            kind: item.kind,
            source: 'hungryroot',
            quantity: item.quantity,
          },
        })
        created += 1
      }
    }
  })
  return { created, updated }
}
