import { db } from './client'
import { listMembers } from './household'
import { assignSlot, fitServings, NOT_QUICK } from './plan'
import { quickAddMacros, recipeMacros } from './planMacros'
import { listQuickAdds, quickAddItem } from './quickAdds'
import { quickAddSales } from './quickAddSales'
import { MEALS, type Meal } from '@/app/plan/window'
import { resolveConfig } from '@/lib/config'
import { calendarDay, daysOfWeek, startOfWeek } from '@/lib/plan/dates'
import { hasGoals } from '@/lib/plan/goals'
import { mealIsOver, pickPortions, pickSides, type DayMeal, type Side } from '@/lib/plan/autofill'
import { roomAt, shareOut, type MealCell, type ShareDish } from '@/lib/plan/meals'
import { NOBODY } from '@/lib/plan/preplan'
import { pickMacros, scaleMacros, sumLane, type SlotMacros } from '@/lib/plan/macros'

/**
 * The days of a generated week: its recipes put on meals nobody has filled, and
 * quick adds beside them where someone would fall short of their goals.
 */

const DAY_MS = 86_400_000

const during = (weekStart: Date) => ({
  gte: weekStart,
  lt: new Date(weekStart.getTime() + 7 * DAY_MS),
})

/**
 * Picks that starting the week over may take out: not on the shopping list, not
 * on a day the cook chose, and not already eaten.
 */
export async function replaceableItems(week: Date, now: Date): Promise<string[]> {
  const items = await db.planItem.findMany({
    where: {
      weekStart: startOfWeek(week),
      recipeId: { not: null },
      listedAt: null,
      settled: false,
      slots: { none: { OR: [{ auto: false }, { date: { lt: calendarDay(now) } }] } },
      ...NOT_QUICK,
    },
    select: { id: true },
  })
  return items.map((item) => item.id)
}

/** A meal to cook for, and who will be eating it. */
export interface OpenMeal extends MealCell {
  /** Null is the one lane of a plan with nobody in the household. */
  lanes: (string | null)[]
}

/**
 * The meals among some of a week's that a recipe can go on: not passed, and
 * with somebody who has nothing there yet. A quick add everyone has there does
 * not feed them, so a dish may go beside it. Entries about to be taken out,
 * `leaving`, do not count.
 */
export async function openMeals(
  week: Date,
  now: Date,
  cells: MealCell[],
  leaving = new Set<string>(),
): Promise<OpenMeal[]> {
  const weekStart = startOfWeek(week)
  const today = calendarDay(now)
  const [members, all] = await Promise.all([
    listMembers(),
    db.planSlot.findMany({
      where: {
        date: during(weekStart),
        // Quick adds the generator chose are chosen again around what goes here.
        NOT: { auto: true, listedAt: null, item: { kind: 'quick' } },
      },
      select: { date: true, meal: true, memberId: true, itemId: true, item: { select: { kind: true } } },
    }),
  ])
  const slots = all.filter((slot) => !leaving.has(slot.itemId))
  const everyone = members.length === 0 ? [NOBODY] : members.map((member) => member.id)
  const days = daysOfWeek(weekStart)
  return cells.flatMap(({ day, meal }) => {
    const date = days[day]
    if (mealIsOver(date, meal, today, now.getHours())) return []
    const { lanes } = roomAt(
      everyone,
      slots
        .filter((slot) => slot.date.getTime() === date.getTime() && slot.meal === meal)
        .map((slot) => ({ lane: slot.memberId ?? NOBODY, quick: slot.item.kind === 'quick' })),
    )
    return lanes.length === 0 ? [] : [{ day, meal, lanes: lanes.map((id) => id || null) }]
  })
}

/** Recipes of a week that are on no day, and whether each is for breakfast. */
export async function waitingDishes(week: Date): Promise<(ShareDish & { breakfast: boolean })[]> {
  const items = await db.planItem.findMany({
    where: {
      weekStart: startOfWeek(week),
      slots: { none: {} },
      OR: [{ recipeId: { not: null } }, { kind: 'recipe' }],
      ...NOT_QUICK,
    },
    include: { recipe: { select: { tags: { select: { tag: { select: { name: true } } } } } } },
    orderBy: { createdAt: 'asc' },
  })
  return items.map((item) => ({
    itemId: item.id,
    servings: item.servings,
    scales: item.listedAt === null,
    breakfast: item.recipe?.tags.some(({ tag }) => tag.name === 'breakfast') ?? false,
  }))
}

/** Puts dishes on meals, makes enough of each, and returns how many meals that filled. */
export async function placeDishes(week: Date, dishes: ShareDish[], open: OpenMeal[]): Promise<number> {
  const days = daysOfWeek(startOfWeek(week))
  const placed = shareOut(dishes, open)
  await db.planSlot.createMany({
    data: placed.flatMap(({ itemId, cell }) => {
      const { day, meal, lanes } = open[cell]
      return lanes.map((memberId) => ({ itemId, date: days[day], meal, memberId, auto: true }))
    }),
  })
  for (const dish of dishes) {
    if (!dish.scales || dish.servings === null) continue
    const eaten = placed
      .filter(({ itemId }) => itemId === dish.itemId)
      .reduce((sum, { cell }) => sum + open[cell].lanes.length, 0)
    if (eaten <= dish.servings) continue
    const item = await db.planItem.findUnique({
      where: { id: dish.itemId },
      select: { recipe: { select: { servings: true } } },
    })
    // Whole batches, so that leftovers are of a dish made twice over.
    const batch = item?.recipe?.servings ?? 1
    await db.planItem.update({
      where: { id: dish.itemId },
      data: { servings: Math.ceil(eaten / batch) * batch },
    })
  }
  return placed.length
}

/**
 * Fits some generated days to everybody's goals again: how much each person has
 * of a dish, then the quick adds beside it. What is on the shopping list, or was
 * put there by hand, stays and counts. Days gone by are left alone. Returns how
 * many quick adds were added.
 */
export async function balanceDays(dates: Date[], now: Date): Promise<number> {
  const today = calendarDay(now)
  const coming = dates.filter((date) => date >= today)
  if (coming.length === 0) return 0
  const isOver = (date: Date, meal: Meal) => mealIsOver(date, meal, today, now.getHours())
  await db.planSlot.deleteMany({
    where: {
      OR: coming.map((date) => ({ date, meal: { in: MEALS.filter((meal) => !isOver(date, meal)) } })),
      auto: true,
      listedAt: null,
      item: { kind: 'quick' },
    },
  })

  const [config, members, allQuickAdds, settled, slots] = await Promise.all([
    resolveConfig(),
    listMembers(),
    listQuickAdds(),
    db.planItem.findMany({
      where: { weekStart: { in: coming.map(startOfWeek) }, settled: true, quickAddId: { not: null } },
      select: { quickAddId: true },
    }),
    db.planSlot.findMany({
      where: { date: { in: coming } },
      include: { item: { include: { quickAdd: true } } },
    }),
  ])
  // Who has these was decided, so they are not offered to anybody else.
  const decided = new Set(settled.map((item) => item.quickAddId))
  const quickAdds = allQuickAdds.filter((quickAdd) => !decided.has(quickAdd.id))
  const people = config.plan.suggestByGoals ? members.filter((member) => hasGoals(member.goals)) : []
  const recipes = await recipeMacros(slots.flatMap((slot) => slot.item.recipeId ?? []))
  type Slot = (typeof slots)[number]

  const servingOf = ({ item }: Slot): SlotMacros =>
    item.quickAdd !== null
      ? quickAddMacros(item.quickAdd)
      : ((item.recipeId !== null && recipes.get(item.recipeId)) || { macros: null, gap: null })
  const mealOf = (own: Slot[], meal: Meal) => {
    const there = own.filter((slot) => slot.meal === meal)
    const { totals } = sumLane(
      there.map((slot) => {
        const { macros, gap } = servingOf(slot)
        return { name: slot.item.name, gap, macros: macros && scaleMacros(macros, slot.servings) }
      }),
    )
    return { there, totals }
  }
  const slotsOf = (memberId: string, date: Date) =>
    slots.filter((slot) => slot.memberId === memberId && slot.date.getTime() === date.getTime())

  // A dish already shopped for is as big as it is going to get.
  const adjustable = slots.filter(
    (slot) =>
      slot.auto &&
      slot.item.kind !== 'quick' &&
      slot.item.listedAt === null &&
      slot.item.servings !== null &&
      !isOver(slot.date, slot.meal as Meal),
  )
  const before = new Map(adjustable.map((slot) => [slot.id, slot.servings]))
  for (const slot of adjustable) slot.servings = 1

  const isGenerated = (slot: Slot) => slot.auto && slot.item.kind !== 'quick'
  const onSale = people.length === 0 ? new Map() : await quickAddSales(quickAdds, coming[0], today)
  // Days each is on already, so that a week is not seven days of one snack.
  const used = new Map<string, number>()
  const use = (memberId: string, id: string) =>
    used.set(`${memberId}:${id}`, (used.get(`${memberId}:${id}`) ?? 0) + 1)
  for (const { memberId, item } of slots) {
    if (memberId !== null && item.quickAddId !== null) use(memberId, item.quickAddId)
  }
  const dayOf = (memberId: string, date: Date) => {
    const own = slotsOf(memberId, date)
    const generated = own.some(isGenerated)
    // Once a day is enough of anything, whoever put it there.
    const had = new Set(own.map((slot) => slot.item.quickAddId))
    return {
      own,
      meals: MEALS.map((meal): DayMeal => {
        const { there, totals } = mealOf(own, meal)
        return {
          meal,
          macros: totals,
          open:
            !isOver(date, meal) &&
            // With no figures for what is there, no telling what is short.
            (there.length === 0 || totals !== null) &&
            // These rarely have a recipe, so a quick add can be all there is.
            (meal === 'breakfast' || meal === 'snack' ? generated : there.some(isGenerated)),
        }
      }),
      sides: quickAdds
        .filter((quickAdd) => !had.has(quickAdd.id))
        .map((quickAdd): Side => ({
          id: quickAdd.id,
          macros: pickMacros(quickAdd),
          meals: quickAdd.autoMeals,
          onSale: onSale.has(quickAdd.id),
          used: used.get(`${memberId}:${quickAdd.id}`) ?? 0,
        })),
    }
  }

  for (const date of coming) {
    // Portions chosen by hand, or for somebody without goals, of the same dishes.
    const changing = new Set(people.map((person) => person.id))
    const set = new Map<string, number>()
    for (const slot of slots) {
      if (slot.date.getTime() !== date.getTime()) continue
      if (before.has(slot.id) && slot.memberId !== null && changing.has(slot.memberId)) continue
      const dish = `${slot.itemId}:${slot.meal}`
      set.set(dish, (set.get(dish) ?? 0) + slot.servings)
    }
    const portions = pickPortions(
      people.map((person) => {
        const { own, meals, sides } = dayOf(person.id, date)
        return {
          goals: person.goals,
          meals,
          sides,
          dishes: own.flatMap((slot) => {
            const { macros } = servingOf(slot)
            return before.has(slot.id) && macros !== null
              ? [{ slot: slot.id, dish: `${slot.itemId}:${slot.meal}`, meal: slot.meal as Meal, macros }]
              : []
          }),
        }
      }),
      set,
    )
    for (const slot of adjustable) slot.servings = portions.get(slot.id) ?? slot.servings
  }
  await db.$transaction(
    adjustable
      .filter((slot) => slot.servings !== before.get(slot.id))
      .map((slot) => db.planSlot.update({ where: { id: slot.id }, data: { servings: slot.servings } })),
  )
  for (const itemId of new Set(adjustable.map((slot) => slot.itemId))) await fitServings(itemId)

  let added = 0
  for (const person of people) {
    for (const date of coming) {
      const { meals, sides } = dayOf(person.id, date)
      for (const { id, meal } of pickSides(meals, person.goals, sides)) {
        const itemId = await quickAddItem(id, date)
        if (itemId === null) continue
        await assignSlot({ itemId, date, meal, memberId: person.id, auto: true })
        use(person.id, id)
        added += 1
      }
    }
  }
  return added
}

/** The days a generated pick is on, whose quick adds were chosen to go with it. */
export async function generatedDates(itemId: string): Promise<Date[]> {
  const slots = await db.planSlot.findMany({
    where: { itemId, auto: true },
    select: { date: true },
    distinct: ['date'],
  })
  return slots.map((slot) => slot.date)
}
