import { db } from './client'
import { titleKey } from './plan'
import { isoDay, startOfWeek } from '@/lib/plan/dates'

const DAY_MS = 86_400_000

export interface PastWeekEntry {
  itemId: string
  name: string
  /** A quick add only comes along with its days. */
  quick: boolean
  /** How many meals it filled. */
  meals: number
}

export interface PastWeek {
  weekStart: string
  favorite: boolean
  name: string | null
  entries: PastWeekEntry[]
}

/** Sets only what is given. A blank name takes the name off. */
export async function setWeekInfo(
  week: Date,
  patch: { favorite?: boolean; name?: string | null },
): Promise<void> {
  const weekStart = startOfWeek(week)
  const data = {
    ...(patch.favorite === undefined ? {} : { favorite: patch.favorite }),
    ...(patch.name === undefined ? {} : { name: patch.name?.trim() || null }),
  }
  await db.planWeekInfo.upsert({
    where: { weekStart },
    create: { weekStart, ...data },
    update: data,
  })
}

/**
 * Weeks before the one holding `today` that had something planned, newest
 * first. Asking for favorites also brings a favorite from this week or later,
 * so a week does not seem to lose its mark until it has passed.
 */
export async function listPastWeeks(
  today: Date,
  options: { query?: string; favorites?: boolean; limit: number },
): Promise<{ weeks: PastWeek[]; more: boolean }> {
  const favorites = options.favorites ?? false
  const info = new Map(
    (await db.planWeekInfo.findMany()).map((row) => [row.weekStart.getTime(), row]),
  )
  const starred = [...info.values()].filter((row) => row.favorite).map((row) => row.weekStart)
  const items = await db.planItem.findMany({
    where: {
      weekStart: favorites ? { in: starred } : { lt: startOfWeek(today) },
      // Groceries are what that week's box held, not something to plan again.
      kind: { not: 'grocery' },
      // A quick add taken back off every day leaves its stand-in behind.
      OR: [{ kind: { not: 'quick' } }, { slots: { some: {} } }],
    },
    include: {
      recipe: { select: { title: true } },
      quickAdd: { select: { name: true } },
      _count: { select: { slots: true } },
    },
    orderBy: [{ weekStart: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
  })

  const weeks = new Map<number, PastWeek>()
  for (const item of items) {
    const key = item.weekStart.getTime()
    let week = weeks.get(key)
    if (week === undefined) {
      const about = info.get(key)
      week = {
        weekStart: isoDay(item.weekStart),
        favorite: about?.favorite ?? false,
        name: about?.name ?? null,
        entries: [],
      }
      weeks.set(key, week)
    }
    week.entries.push({
      itemId: item.id,
      name: item.recipe?.title ?? item.quickAdd?.name ?? item.name,
      quick: item.kind === 'quick',
      meals: item._count.slots,
    })
  }

  const query = titleKey(options.query ?? '')
  const matching = [...weeks.values()].filter(
    (week) =>
      query === '' ||
      titleKey(week.name ?? '').includes(query) ||
      week.entries.some((entry) => titleKey(entry.name).includes(query)),
  )
  return { weeks: matching.slice(0, options.limit), more: matching.length > options.limit }
}

/**
 * Copies entries of one week into another, on the same weekdays when `days` is
 * set. Only ever adds: what the week already has counts as the copy, so doing
 * it twice changes nothing. A recipe the old week had twice is copied twice.
 */
export async function copyWeek(input: {
  from: Date
  to: Date
  itemIds: string[]
  days: boolean
}): Promise<{ recipes: number; meals: number }> {
  const from = startOfWeek(input.from)
  const to = startOfWeek(input.to)
  const shift = to.getTime() - from.getTime()
  if (shift === 0) return { recipes: 0, meals: 0 }

  return db.$transaction(async (tx) => {
    const [source, target] = await Promise.all([
      tx.planItem.findMany({
        where: {
          id: { in: input.itemIds },
          weekStart: from,
          kind: { notIn: input.days ? ['grocery'] : ['grocery', 'quick'] },
        },
        include: {
          recipe: { select: { title: true } },
          slots: {
            where: { date: { gte: from, lt: new Date(from.getTime() + 7 * DAY_MS) } },
            orderBy: { sortOrder: 'asc' },
          },
        },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
      tx.planItem.findMany({
        where: { weekStart: to, kind: { not: 'grocery' } },
        include: { recipe: { select: { title: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    ])

    type Entry = { quickAddId: string | null; name: string; recipe: { title: string } | null }
    // By title, so a typed name and the recipe it names are the same dish.
    const keyOf = (item: Entry) =>
      item.quickAddId !== null ? `quick:${item.quickAddId}` : titleKey(item.recipe?.title ?? item.name)
    const existing = new Map<string, string[]>()
    for (const item of target) {
      existing.set(keyOf(item), [...(existing.get(keyOf(item)) ?? []), item.id])
    }

    const planned = await tx.planSlot.findMany({
      where: { date: { gte: to, lt: new Date(to.getTime() + 7 * DAY_MS) } },
    })
    const cell = (date: Date, meal: string, memberId: string | null) =>
      `${date.getTime()}:${meal}:${memberId}`
    const taken = new Set(
      planned.map((slot) => `${slot.itemId}@${cell(slot.date, slot.meal, slot.memberId)}`),
    )
    const nextOrder = new Map<string, number>()
    for (const slot of planned) {
      const at = cell(slot.date, slot.meal, slot.memberId)
      nextOrder.set(at, Math.max(nextOrder.get(at) ?? 0, slot.sortOrder + 1))
    }

    let recipes = 0
    const slots: { itemId: string; date: Date; meal: string; memberId: string | null; servings: number; auto: boolean; from: number }[] = []
    for (const item of source) {
      let itemId = existing.get(keyOf(item))?.shift()
      if (itemId === undefined) {
        const created = await tx.planItem.create({
          data: {
            weekStart: to,
            name: item.name,
            kind: item.kind,
            source: item.source,
            recipeId: item.recipeId,
            quantity: item.quantity,
            // Bigger portions belong to the days they were for.
            servings: item.servings === null || input.days ? item.servings : item.servings - item.extra,
            extra: input.days ? item.extra : 0,
            quickAddId: item.quickAddId,
          },
          select: { id: true },
        })
        itemId = created.id
        if (item.kind !== 'quick') recipes += 1
      }
      if (!input.days) continue
      // The same thing twice in one meal is two servings, and is copied as two.
      for (const slot of item.slots) {
        const date = new Date(slot.date.getTime() + shift)
        if (taken.has(`${itemId}@${cell(date, slot.meal, slot.memberId)}`)) continue
        slots.push({ itemId, date, meal: slot.meal, memberId: slot.memberId, servings: slot.servings,
          // Still to be shopped for. A recipe copied is a recipe chosen.
          auto: slot.auto && item.kind === 'quick', from: slot.sortOrder })
      }
    }

    // A main and its side keep the order they had.
    slots.sort((a, b) => a.from - b.from)
    for (const { itemId, date, meal, memberId, servings, auto } of slots) {
      const at = cell(date, meal, memberId)
      const sortOrder = nextOrder.get(at) ?? 0
      nextOrder.set(at, sortOrder + 1)
      await tx.planSlot.create({ data: { itemId, date, meal, memberId, servings, auto, sortOrder } })
    }
    return { recipes, meals: slots.length }
  })
}
