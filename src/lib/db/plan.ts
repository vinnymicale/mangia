import { db } from './client'
import { calendarDay, laneKey, slotKey, startOfDayUtc, startOfWeek, weekStartsBetween } from '@/lib/plan/dates'
import type { ImportItem } from '@/lib/hungryroot/parse'
import { scaleMacros, sumLane, type LaneMacros, type SlotMacros } from '@/lib/plan/macros'
import { quickAddMacros, recipeMacros } from './planMacros'
import { placesFilled } from '@/lib/plan/servings'

// Re-exported so the callers that already reach for it here keep working.
export { slotKey }

export interface PoolItem {
  id: string
  name: string
  kind: string
  source: string
  recipeId: string | null
  quantity: number | null
  /** How many lanes this can fill. Null = not tracked, so it never greys out. */
  servings: number | null
  /** Servings already on days, across every date. Computed, never stored. */
  servingsUsed: number
  sortOrder: number
  /** As on SlotEntry. */
  recipeHref: string | null
}

export interface SlotEntry {
  id: string
  itemId: string
  name: string
  kind: string
  /** Whose lane this sits in. Null is the unassigned lane. */
  memberId: string | null
  /** How many servings they have of it. */
  servings: number
  sortOrder: number
  /** The recipe's page, made for this week's servings. Null with no recipe. */
  recipeHref: string | null
}

export interface PlanWeek {
  weekStart: Date
  pool: PoolItem[]
  slots: Record<string, SlotEntry[]>
  /** What each lane of each day comes to, by laneKey. Empty lanes have none. */
  macros: Record<string, LaneMacros>
  favorite: boolean
  /** What the cook called this week, if anything. */
  name: string | null
}

/** Stand-ins for quick adds are not entries of the week's list. */
export const NOT_QUICK = { kind: { not: 'quick' } }

const DAY_MS = 86_400_000

// Pools read the way the cook thinks: recipes first, then meals, then the
// loose groceries, then whatever was typed by hand.
const KIND_ORDER = ['recipe', 'meal', 'grocery', 'manual']

function kindRank(kind: string): number {
  const i = KIND_ORDER.indexOf(kind)
  return i === -1 ? KIND_ORDER.length : i
}

type ItemRow = {
  id: string
  name: string
  kind: string
  source: string
  recipeId: string | null
  quantity: number | null
  servings: number | null
  sortOrder: number
  recipe: { title: string } | null
}

type Titles = Map<string, string>

/**
 * Where an entry's recipe is. A name typed on the board counts as the recipe
 * with exactly that title, but opens it as written: its servings were filled in
 * from the household, not chosen for the recipe.
 */
export function recipeHrefOf(
  item: { recipeId: string | null; name: string; servings: number | null; kind?: string },
  idByTitle: Titles = new Map(),
): string | null {
  if (item.recipeId !== null) {
    const query = item.servings === null ? '' : `?servings=${item.servings}`
    return `/recipes/${item.recipeId}${query}`
  }
  // A quick add is what it says it is, whatever a recipe happens to be called.
  if (item.kind === 'quick') return null
  const id = idByTitle.get(titleKey(item.name))
  return id === undefined ? null : `/recipes/${id}`
}

/** Recipe ids by title, read only when some entry has no recipe of its own. */
async function titlesFor(
  items: { recipeId: string | null }[],
  tx: Pick<typeof db, 'recipe'> = db,
): Promise<Titles> {
  if (items.every((item) => item.recipeId !== null)) return new Map()
  const recipes = await tx.recipe.findMany({ select: { id: true, title: true } })
  return new Map(recipes.map((recipe) => [titleKey(recipe.title), recipe.id]))
}

function toPoolItem(row: ItemRow, servingsUsed = 0, titles?: Titles): PoolItem {
  return {
    id: row.id,
    // A pointer, never a copy: show the live recipe title when there is one.
    name: row.recipe?.title ?? row.name,
    kind: row.kind,
    source: row.source,
    recipeId: row.recipeId,
    quantity: row.quantity,
    servings: row.servings,
    servingsUsed,
    sortOrder: row.sortOrder,
    recipeHref: recipeHrefOf(row, titles),
  }
}

/** One slot row as the board reads it. */
function toSlotEntry(slot: SlotRow, titles?: Titles): SlotEntry {
  return {
    id: slot.id,
    itemId: slot.itemId,
    name: slot.item.recipe?.title ?? slot.item.quickAdd?.name ?? slot.item.name,
    kind: slot.item.kind,
    memberId: slot.memberId,
    servings: slot.servings,
    sortOrder: slot.sortOrder,
    recipeHref: recipeHrefOf(slot.item, titles),
  }
}

type SlotRow = {
  id: string
  itemId: string
  memberId: string | null
  servings: number
  sortOrder: number
  item: {
    name: string
    kind: string
    recipeId: string | null
    servings: number | null
    recipe: { title: string } | null
    quickAdd: { name: string } | null
  }
}

/** What a slot needs to know about its item. */
const SLOT_INCLUDE = {
  item: { include: { recipe: { select: { title: true } }, quickAdd: true } },
} as const

/**
 * Two queries for the whole window, grouped in memory — not one query per week.
 */
export async function listPlanWeeks(from: Date, weeks: number): Promise<PlanWeek[]> {
  const starts = weekStartsBetween(from, weeks)
  const first = starts[0]
  const end = new Date(starts[starts.length - 1].getTime() + 7 * DAY_MS)

  const [items, slots, info] = await Promise.all([
    db.planItem.findMany({
      where: { weekStart: { in: starts }, ...NOT_QUICK },
      include: { recipe: { select: { title: true } } },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    }),
    db.planSlot.findMany({
      where: { date: { gte: first, lt: end } },
      include: SLOT_INCLUDE,
      orderBy: { sortOrder: 'asc' },
    }),
    db.planWeekInfo.findMany({ where: { weekStart: { in: starts } } }),
  ])

  // Servings used counts every slot an item fills, whatever week it sits in:
  // one item can be planned outside the window it was pooled in, and a count
  // that stopped at the window would show it as still available.
  // One grouped query for the whole page, not one per item.
  const used = await db.planSlot.groupBy({
    by: ['itemId'],
    where: { itemId: { in: items.map((i) => i.id) } },
    _sum: { servings: true },
  })
  const usedByItem = new Map(used.map((u) => [u.itemId, u._sum.servings ?? 0]))
  const titles = await titlesFor([...items, ...slots.map((slot) => slot.item)])

  // The same rule as recipeHrefOf: a typed name counts as the recipe it names.
  const recipeOf = ({ item }: (typeof slots)[number]) =>
    item.kind === 'quick' ? null : (item.recipeId ?? titles.get(titleKey(item.name)) ?? null)
  const byRecipe = await recipeMacros(slots.flatMap((slot) => recipeOf(slot) ?? []))
  const servingOf = (slot: (typeof slots)[number]): SlotMacros => {
    if (slot.item.quickAdd !== null) return quickAddMacros(slot.item.quickAdd)
    const recipeId = recipeOf(slot)
    return (recipeId !== null && byRecipe.get(recipeId)) || { macros: null, gap: 'no recipe' }
  }
  const macrosOf = (slot: (typeof slots)[number]): SlotMacros => {
    const { macros, gap } = servingOf(slot)
    return { macros: macros && scaleMacros(macros, slot.servings), gap }
  }

  return starts.map((weekStart) => {
    const pool = items
      .filter((i) => i.weekStart.getTime() === weekStart.getTime())
      .map((i) => toPoolItem(i, usedByItem.get(i.id) ?? 0, titles))
      .sort((a, b) => kindRank(a.kind) - kindRank(b.kind))

    const weekEnd = new Date(weekStart.getTime() + 7 * DAY_MS)
    const grouped: Record<string, SlotEntry[]> = {}
    const lanes: Record<string, ({ name: string } & SlotMacros)[]> = {}
    for (const slot of slots) {
      if (slot.date < weekStart || slot.date >= weekEnd) continue
      const key = slotKey(slot.date, slot.meal, slot.memberId)
      const entry = toSlotEntry(slot, titles)
      ;(grouped[key] ??= []).push(entry)
      ;(lanes[laneKey(slot.date, slot.memberId)] ??= []).push({ name: entry.name, ...macrosOf(slot) })
    }
    const macros = Object.fromEntries(
      Object.entries(lanes).map(([key, entries]) => [key, sumLane(entries)]),
    )
    const about = info.find((row) => row.weekStart.getTime() === weekStart.getTime())

    return {
      weekStart,
      pool,
      slots: grouped,
      macros,
      favorite: about?.favorite ?? false,
      name: about?.name ?? null,
    }
  })
}

/** Recipe titles as they are looked up from a typed plan entry. */
export const titleKey = (title: string) => title.trim().toLowerCase().replace(/\s+/g, ' ')

export interface TonightEntry {
  name: string
  recipeHref: string | null
  /** Who is having it, when it is not everybody. */
  members: string[]
}

/** What is planned for dinner on the day it is where the server runs. */
export async function plannedTonight(now: Date): Promise<TonightEntry[]> {
  const [slots, household] = await Promise.all([
    db.planSlot.findMany({
      where: { date: calendarDay(now), meal: 'dinner' },
      include: {
        ...SLOT_INCLUDE,
        member: { select: { name: true, sortOrder: true } },
      },
      orderBy: { sortOrder: 'asc' },
    }),
    db.householdMember.count(),
  ])
  const titles = await titlesFor(slots.map((slot) => slot.item))
  return [...new Set(slots.map((slot) => slot.itemId))].map((itemId) => {
    const own = slots.filter((slot) => slot.itemId === itemId)
    const { item } = own[0]
    const members = own
      .flatMap(({ member }) => (member === null ? [] : [member]))
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((member) => member.name)
    return {
      name: item.recipe?.title ?? item.quickAdd?.name ?? item.name,
      recipeHref: recipeHrefOf(item, titles),
      members: new Set(members).size >= household ? [] : [...new Set(members)],
    }
  })
}

export interface WeekRecipe {
  itemId: string
  name: string
  kind: string
  /** Null when nothing in the library goes by that name. */
  recipeId: string | null
  /** Already put on the shopping list. */
  listed: boolean
  /** How many times over the recipe this week's servings come to. */
  times: number
  /** This week's servings, and what the recipe makes. Null when not known. */
  servings: number | null
  recipeServings: number | null
  /** How many of those servings are for bigger portions. */
  extra: number
  /** How many of the week's recipes it counts as: twice over is two nights. */
  nights: number
  /** Still a free choice: from the library, and nothing bought for it yet. */
  changeable: boolean
}

/**
 * What is in one week's pool, with each entry tied to its recipe. A name typed
 * on the board carries no recipe id, so an exact title counts as the recipe.
 */
export async function listWeekRecipes(
  weekStart: Date,
  tx: Pick<typeof db, 'planItem' | 'recipe'> = db,
): Promise<WeekRecipe[]> {
  const items = await tx.planItem.findMany({
    where: { weekStart: startOfWeek(weekStart), ...NOT_QUICK },
    include: {
      recipe: { select: { title: true, servings: true } },
    },
    orderBy: { createdAt: 'asc' },
  })
  const idByTitle = await titlesFor(items, tx)
  return items.map((item) => ({
    itemId: item.id,
    name: item.recipe?.title ?? item.name,
    kind: item.kind,
    recipeId: item.recipeId ?? idByTitle.get(titleKey(item.name)) ?? null,
    listed: item.listedAt !== null,
    // Only an entry added as a recipe had its servings set for that recipe.
    times: item.servings && item.recipe?.servings ? item.servings / item.recipe.servings : 1,
    servings: item.servings,
    recipeServings: item.recipe?.servings ?? null,
    extra: item.extra,
    nights: placesFilled(
      item.servings && item.recipe?.servings ? (item.servings - item.extra) / item.recipe.servings : 1,
    ),
    changeable: item.recipeId !== null && item.listedAt === null,
  }))
}

/**
 * Which week each recipe is next planned for, from the given week on, keyed by
 * recipe id. Entries typed on the board count by title.
 */
export async function plannedWeeks(
  recipes: { id: string; title: string }[],
  from: Date,
): Promise<Map<string, Date>> {
  if (recipes.length === 0) return new Map()
  const items = await db.planItem.findMany({
    where: { weekStart: { gte: startOfWeek(from) }, ...NOT_QUICK },
    select: { recipeId: true, name: true, weekStart: true },
    orderBy: { weekStart: 'asc' },
  })
  const idByTitle = new Map(recipes.map((recipe) => [titleKey(recipe.title), recipe.id]))
  const weeks = new Map<string, Date>()
  for (const item of items) {
    const id = item.recipeId ?? idByTitle.get(titleKey(item.name))
    if (id !== undefined && !weeks.has(id)) weeks.set(id, item.weekStart)
  }
  return weeks
}

export async function createPlanItem(input: {
  weekStart: Date
  name: string
  kind: string
  source: string
  recipeId?: string | null
  quantity?: number | null
  servings?: number | null
}): Promise<PoolItem> {
  const row = await db.planItem.create({
    data: {
      weekStart: startOfWeek(input.weekStart),
      name: input.name,
      kind: input.kind,
      source: input.source,
      recipeId: input.recipeId ?? null,
      quantity: input.quantity ?? null,
      servings: input.servings ?? null,
    },
    include: { recipe: { select: { title: true } } },
  })
  // Freshly created: nothing can be planned against it yet.
  return toPoolItem(row, 0)
}

/**
 * Sets this week's servings for one pooled item. Never touches the recipe:
 * the stepper is about this week's plan, not the library.
 */
export async function setPlanItemServings(
  id: string,
  servings: number | null,
): Promise<PoolItem> {
  const { extra, recipe } = await db.planItem.findUniqueOrThrow({
    where: { id },
    select: { extra: true, recipe: { select: { servings: true } } },
  })
  const row = await db.planItem.update({
    where: { id },
    data: {
      servings,
      // What is taken off comes off the bigger portions first.
      extra: Math.min(extra, Math.max(0, (servings ?? 0) - (recipe?.servings ?? 0))),
    },
    include: { recipe: { select: { title: true } } },
  })
  return toPoolItem(row, await servingsOnDays(id))
}

async function servingsOnDays(itemId: string): Promise<number> {
  const { _sum } = await db.planSlot.aggregate({ where: { itemId }, _sum: { servings: true } })
  return _sum.servings ?? 0
}

/**
 * Makes a planned recipe as big as the portions on its days need, and no smaller
 * than it was going to be. Not once it is shopped for.
 */
export async function fitServings(itemId: string): Promise<void> {
  const item = await db.planItem.findUnique({ where: { id: itemId } })
  if (item === null || item.recipeId === null || item.servings === null || item.listedAt !== null) return
  const usual = item.servings - item.extra
  const extra = Math.max(0, Math.ceil((await servingsOnDays(itemId)) - usual))
  if (extra !== item.extra) {
    await db.planItem.update({ where: { id: itemId }, data: { extra, servings: usual + extra } })
  }
}

/** Sets how much of a planned meal one person has. Null when it is gone. */
export async function setSlotServings(id: string, servings: number): Promise<SlotEntry | null> {
  const { count } = await db.planSlot.updateMany({ where: { id }, data: { servings } })
  if (count === 0) return null
  const slot = await db.planSlot.findUniqueOrThrow({ where: { id }, include: SLOT_INCLUDE })
  if (slot.item.kind !== 'quick') {
    // Chosen by hand, so generating the week again leaves it be.
    await db.planSlot.update({ where: { id }, data: { auto: false } })
    await fitServings(slot.itemId)
  }
  return toSlotEntry(slot)
}

export async function deletePlanItem(id: string): Promise<void> {
  await db.planItem.delete({ where: { id } })
}

export async function assignSlot(input: {
  itemId: string
  date: Date
  meal: string
  memberId?: string | null
  /** Put there by the week generator. */
  auto?: boolean
}): Promise<SlotEntry> {
  const date = startOfDayUtc(input.date)
  const memberId = input.memberId ?? null
  // Scoped to the lane: each person's meal orders independently, so a card
  // dropped in Emily's dinner does not sort after Vinny's.
  const last = await db.planSlot.findFirst({
    where: { date, meal: input.meal, memberId },
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true },
  })
  const slot = await db.planSlot.create({
    data: {
      date,
      meal: input.meal,
      itemId: input.itemId,
      memberId,
      auto: input.auto ?? false,
      sortOrder: (last?.sortOrder ?? -1) + 1,
    },
    include: SLOT_INCLUDE,
  })
  return toSlotEntry(slot)
}

/**
 * Puts one item in every member's lane for one meal: "everyone has the tacos".
 *
 * Skips the lanes that already hold the item, so tapping it twice does not
 * double up, and so it can be used to top up a meal that was partly filled by
 * hand. With no household it fills the single unassigned lane, which keeps the
 * control meaning the same thing on a board with nobody on it.
 *
 * One transaction: a half-filled dinner is worse than an untouched one.
 */
export async function fillMeal(input: {
  itemId: string
  date: Date
  meal: string
}): Promise<SlotEntry[]> {
  const date = startOfDayUtc(input.date)
  const members = await db.householdMember.findMany({
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { id: true },
  })
  // No household means one lane, belonging to nobody.
  const laneIds: (string | null)[] = members.length === 0 ? [null] : members.map((m) => m.id)

  const existing = await db.planSlot.findMany({
    where: { date, meal: input.meal },
    select: { itemId: true, memberId: true, sortOrder: true },
  })
  const taken = new Set(
    existing.filter((e) => e.itemId === input.itemId).map((e) => e.memberId ?? 'none'),
  )
  // The next free sortOrder per lane, so the card lands under what is there.
  const nextOrder = new Map<string, number>()
  for (const slot of existing) {
    const key = slot.memberId ?? 'none'
    nextOrder.set(key, Math.max(nextOrder.get(key) ?? -1, slot.sortOrder))
  }

  const wanted = laneIds.filter((memberId) => !taken.has(memberId ?? 'none'))
  if (wanted.length === 0) return []

  const created = await db.$transaction(
    wanted.map((memberId) =>
      db.planSlot.create({
        data: {
          date,
          meal: input.meal,
          itemId: input.itemId,
          memberId,
          sortOrder: (nextOrder.get(memberId ?? 'none') ?? -1) + 1,
        },
        include: SLOT_INCLUDE,
      }),
    ),
  )
  return created.map((slot) => toSlotEntry(slot))
}

export async function moveSlot(
  id: string,
  to: { date: Date; meal: string; memberId?: string | null },
): Promise<SlotEntry> {
  const date = startOfDayUtc(to.date)
  const memberId = to.memberId ?? null
  const last = await db.planSlot.findFirst({
    where: { date, meal: to.meal, memberId, id: { not: id } },
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true },
  })
  const slot = await db.planSlot.update({
    where: { id },
    data: { date, meal: to.meal, memberId, sortOrder: (last?.sortOrder ?? -1) + 1 },
    include: SLOT_INCLUDE,
  })
  // Moved by hand is chosen by hand. A quick add still has to be shopped for.
  if (slot.item.kind !== 'quick') await db.planSlot.update({ where: { id }, data: { auto: false } })
  return toSlotEntry(slot)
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
 * The servings an imported line arrives with.
 *
 * A recipe bundle carries its own count on `pairing.servings`, which the
 * parser puts on the item. A payload from an older bookmarklet has none, and
 * that stays null: the row shows a stepper and the cook says.
 *
 * A packaged meal is one serving per unit, so its quantity *is* its servings.
 * Groceries are not plannable and never show servings at all.
 */
function importServings(item: ImportItem): number | null {
  if (item.kind === 'recipe') return item.servings ?? null
  if (item.kind === 'meal') return item.quantity
  return null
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
        select: { id: true, servings: true },
      })
      const servings = importServings(item)
      if (existing) {
        await tx.planItem.update({
          where: { id: existing.id },
          data: {
            quantity: item.quantity,
            kind: item.kind,
            // Only fill a gap. Re-importing must not stamp on a number the
            // cook set with the stepper, so an existing value is left alone.
            ...(existing.servings === null && servings !== null ? { servings } : {}),
          },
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
            servings,
          },
        })
        created += 1
      }
    }
  })
  return { created, updated }
}
