import { db } from './client'
import { listMembers } from './household'
import { assignSlot, fitServings } from './plan'
import { quickAddItem } from './quickAdds'
import { getSetting, setSetting } from './settings'
import { MEALS, type Meal } from '@/app/plan/window'
import { calendarDay, daysOfWeek, startOfWeek } from '@/lib/plan/dates'
import { COOKED, type MealCell } from '@/lib/plan/meals'
import { habitOf, NOBODY, routineOf, type Cells, type Preplan, type PreplanRow, type RoutineRow } from '@/lib/plan/preplan'

/** Reading and storing what is decided about a week before it is generated. */

const DAY_MS = 86_400_000
const ROUTINE = 'plan.routine'

const during = (weekStart: Date) => ({
  gte: weekStart,
  lt: new Date(weekStart.getTime() + 7 * DAY_MS),
})

const isMeal = (value: unknown): value is Meal => MEALS.includes(value as Meal)

async function readRoutine(): Promise<RoutineRow[]> {
  try {
    const rows: unknown = JSON.parse((await getSetting(ROUTINE)) ?? '[]')
    return Array.isArray(rows) ? (rows as RoutineRow[]).filter((row) => isMeal(row.meal)) : []
  } catch {
    // Only a head start on the next week, so not worth failing over.
    return []
  }
}

/**
 * What is settled for a week: everything somebody put on a day, with all the
 * days it is on. A week nothing was generated for yet starts with the quick
 * adds as they were last set.
 */
export async function listPreplan(week: Date, now: Date): Promise<PreplanRow[]> {
  const weekStart = startOfWeek(week)
  const today = calendarDay(now)
  const [members, items] = await Promise.all([
    listMembers(),
    db.planItem.findMany({
      where: { weekStart, kind: { not: 'grocery' } },
      include: {
        recipe: { select: { title: true } },
        quickAdd: { select: { name: true, autoMeals: true, archivedAt: true } },
        slots: { where: { date: during(weekStart) }, orderBy: { date: 'asc' } },
      },
      orderBy: { createdAt: 'asc' },
    }),
  ])
  const lanes = members.length === 0 ? [NOBODY] : members.map((member) => member.id)
  const generated = items.some((item) => item.slots.some((slot) => slot.auto))

  const rows: PreplanRow[] = []
  for (const item of items) {
    const quick = item.kind === 'quick'
    const about = {
      itemId: item.id,
      quickAddId: item.quickAddId,
      recipeId: item.recipeId,
      name: item.recipe?.title ?? item.quickAdd?.name ?? item.name,
    }
    // A generated dish somebody changed is theirs, on all of its days.
    const theirs = item.settled || item.slots.some((slot) => !slot.auto)
    const slots = theirs ? item.slots.filter((slot) => !quick || !slot.auto) : []
    const byMeal = new Map<Meal, Cells>()
    for (const { meal, date, memberId } of slots) {
      const lane = memberId ?? NOBODY
      if (!isMeal(meal) || !lanes.includes(lane)) continue
      const cells = byMeal.get(meal) ?? {}
      const day = Math.round((date.getTime() - weekStart.getTime()) / DAY_MS)
      cells[lane] = [...new Set([...(cells[lane] ?? []), day])]
      byMeal.set(meal, cells)
    }
    for (const [meal, cells] of byMeal) rows.push({ ...about, was: meal, meal, cells })
    if (byMeal.size > 0 || !item.settled) continue
    // On no day: a dish still looking for one, or a quick add nobody is to have.
    if (!quick) rows.push({ ...about, was: 'dinner', meal: 'dinner', cells: {} })
    else if (generated && item.quickAdd?.archivedAt === null) {
      const meal = MEALS.find((one) => item.quickAdd!.autoMeals.split(',').includes(one)) ?? 'breakfast'
      rows.push({ ...about, was: meal, meal, cells: {} })
    }
  }
  if (generated) return rows

  const routine = (await readRoutine()).filter(
    (row) => !rows.some((other) => other.quickAddId === row.quickAddId),
  )
  const quickAdds = new Map(
    (
      await db.quickAdd.findMany({
        where: { id: { in: routine.map((row) => row.quickAddId) }, archivedAt: null },
        select: { id: true, name: true },
      })
    ).map((quickAdd) => [quickAdd.id, quickAdd.name]),
  )
  const past = daysOfWeek(weekStart).filter((date) => date < today).length
  for (const { quickAddId, meal, cells } of routine) {
    const name = quickAdds.get(quickAddId)
    if (name === undefined) continue
    rows.push({
      itemId: null, was: null, quickAddId, recipeId: null, name, meal,
      cells: Object.fromEntries(
        lanes.flatMap((lane) => (cells[lane] ? [[lane, cells[lane].filter((day) => day >= past)]] : [])),
      ),
    })
  }
  return rows
}

/** The plan entry a row is about, made if the week has none. */
async function itemFor(row: Preplan['rows'][number], weekStart: Date): Promise<string | null> {
  if (row.quickAddId !== null) return quickAddItem(row.quickAddId, weekStart)
  const there = await db.planItem.findFirst({
    where: {
      weekStart,
      ...(row.itemId !== null
        ? { id: row.itemId }
        : row.recipeId !== null
          ? { recipeId: row.recipeId }
          : { kind: 'meal', recipeId: null, name: row.name }),
    },
    select: { id: true },
  })
  // Gone since the dialog was opened: whoever took it out meant it.
  if (there !== null || row.itemId !== null) return there?.id ?? null
  if (row.recipeId === null) {
    const item = await db.planItem.create({
      data: { weekStart, name: row.name, kind: 'meal', source: 'manual' },
    })
    return item.id
  }
  const recipe = await db.recipe.findUnique({ where: { id: row.recipeId } })
  if (recipe === null) return null
  // Enough whole batches for everybody it is ticked for.
  const eaten = Object.values(row.cells).reduce((sum, days) => sum + days.length, 0)
  const batches = recipe.servings ? Math.max(1, Math.ceil(eaten / recipe.servings)) : 1
  const item = await db.planItem.create({
    data: {
      weekStart, name: recipe.title, kind: 'recipe', source: 'mangia', recipeId: recipe.id,
      servings: recipe.servings && recipe.servings * batches,
    },
  })
  return item.id
}

/**
 * Makes a week's days match what was decided. Days gone by are left alone, and
 * so is anything the dialog did not show. A generated dish gives up a meal
 * something else was decided for, and is placed again with the rest.
 */
export async function applyPreplan(week: Date, now: Date, { rows, removed }: Preplan): Promise<void> {
  const weekStart = startOfWeek(week)
  const today = calendarDay(now)
  const days = daysOfWeek(weekStart)
  const coming = { gte: today > weekStart ? today : weekStart, lt: during(weekStart).lt }
  const members = await listMembers()
  const lanes = members.length === 0 ? [NOBODY] : members.map((member) => member.id)

  for (const { itemId, meal } of removed) {
    await db.planSlot.deleteMany({ where: { itemId, meal, date: coming, item: { weekStart } } })
    await db.planItem.updateMany({ where: { id: itemId, weekStart }, data: { settled: false } })
  }

  const touched = new Set<string>()
  for (const row of rows) {
    const itemId = await itemFor(row, weekStart)
    if (itemId === null) continue
    touched.add(itemId)
    const quick = row.quickAddId !== null
    await db.planItem.update({ where: { id: itemId }, data: { settled: true } })
    if (quick) {
      await db.planSlot.deleteMany({ where: { itemId, auto: true, listedAt: null, date: coming } })
    }
    const there = await db.planSlot.findMany({ where: { itemId, meal: row.meal, date: coming } })
    for (const lane of lanes) {
      const memberId = lane === NOBODY ? null : lane
      for (const [day, date] of days.entries()) {
        if (date < coming.gte) continue
        const own = there.filter(
          (slot) => slot.memberId === memberId && slot.date.getTime() === date.getTime(),
        )
        const wanted = (row.cells[lane] ?? []).includes(day)
        if (!wanted && own.length > 0) {
          await db.planSlot.deleteMany({ where: { id: { in: own.map((slot) => slot.id) } } })
        }
        if (!wanted || own.length > 0) continue
        if (!quick) {
          await db.planSlot.deleteMany({
            where: {
              date, meal: row.meal, memberId, auto: true,
              item: { kind: { not: 'quick' }, listedAt: null, settled: false },
            },
          })
        }
        await assignSlot({ itemId, date, meal: row.meal, memberId })
      }
    }
  }

  await db.planItem.deleteMany({
    where: {
      id: { in: removed.map(({ itemId }) => itemId).filter((id) => !touched.has(id)) },
      weekStart,
      kind: { not: 'quick' },
      listedAt: null,
      slots: { none: {} },
    },
  })
  for (const itemId of touched) await fitServings(itemId)

  const firstDay = days.filter((date) => date < coming.gte).length
  await setSetting(ROUTINE, JSON.stringify(routineOf(rows, await readRoutine(), firstDay)))
}

/** Something generated that a week has on a day. */
export interface PlannedDish {
  name: string
  day: number
  meal: Meal
  lanes: string[]
  /** Starting over takes it out. */
  replaceable: boolean
}

/** A week's dishes that nobody settled, so not among the rows of `listPreplan`. */
export async function listDishes(week: Date, now: Date): Promise<PlannedDish[]> {
  const weekStart = startOfWeek(week)
  const today = calendarDay(now)
  const items = await db.planItem.findMany({
    where: {
      weekStart, settled: false, kind: { notIn: ['quick', 'grocery'] },
      slots: { some: {}, every: { auto: true } },
    },
    include: {
      recipe: { select: { title: true } },
      slots: { where: { date: during(weekStart) }, orderBy: { date: 'asc' } },
    },
  })
  const dishes = new Map<string, PlannedDish>()
  for (const item of items) {
    const replaceable =
      item.recipeId !== null && item.listedAt === null && item.slots.every((slot) => slot.date >= today)
    for (const { date, meal, memberId } of item.slots) {
      if (!isMeal(meal)) continue
      const day = Math.round((date.getTime() - weekStart.getTime()) / DAY_MS)
      const key = `${item.id}:${meal}:${day}`
      const dish = dishes.get(key) ?? { name: item.recipe?.title ?? item.name, day, meal, lanes: [], replaceable }
      dish.lanes.push(memberId ?? NOBODY)
      dishes.set(key, dish)
    }
  }
  return [...dishes.values()]
}

const MEALS_KEY = 'plan.meals'

/** The meals recipes were last asked for, by meal. Dinners until somebody says otherwise. */
export async function usualMeals(): Promise<Cells> {
  try {
    const cells: unknown = JSON.parse((await getSetting(MEALS_KEY)) ?? 'null')
    if (cells !== null && typeof cells === 'object') return cells as Cells
  } catch {
    // Only a head start, as above.
  }
  return { dinner: [0, 1, 2, 3, 4, 5, 6] }
}

export async function saveUsualMeals(meals: MealCell[], week: Date, now: Date): Promise<void> {
  const cells: Cells = Object.fromEntries(
    COOKED.map((meal) => [meal, meals.filter((cell) => cell.meal === meal).map((cell) => cell.day)]),
  )
  const today = calendarDay(now)
  const firstDay = daysOfWeek(startOfWeek(week)).filter((date) => date < today).length
  await setSetting(MEALS_KEY, JSON.stringify(habitOf(cells, await usualMeals(), firstDay)))
}
