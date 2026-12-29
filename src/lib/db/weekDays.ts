import { db } from './client'
import { listMembers } from './household'
import { assignSlot, listWeekRecipes, NOT_QUICK } from './plan'
import { quickAddMacros, recipeMacros } from './planMacros'
import { listQuickAdds, quickAddItem } from './quickAdds'
import { MEALS, type Meal } from '@/app/plan/window'
import { resolveConfig } from '@/lib/config'
import { calendarDay, daysOfWeek, startOfWeek } from '@/lib/plan/dates'
import { hasGoals } from '@/lib/plan/goals'
import { mealIsOver, pickSides, placeDishes, type DayMeal, type OpenMeal } from '@/lib/plan/autofill'
import { pickMacros, sumLane } from '@/lib/plan/macros'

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
      slots: { none: { OR: [{ auto: false }, { date: { lt: calendarDay(now) } }] } },
      ...NOT_QUICK,
    },
    select: { id: true },
  })
  return items.map((item) => item.id)
}

/** Puts recipes that are on no day yet into meals with nothing in them. */
export async function placeWeek(week: Date, now: Date): Promise<{ meals: number; dates: Date[] }> {
  const weekStart = startOfWeek(week)
  const today = calendarDay(now)
  const [members, picks, slots, onDays] = await Promise.all([
    listMembers(),
    listWeekRecipes(weekStart),
    db.planSlot.findMany({
      where: { date: during(weekStart) },
      select: { date: true, meal: true, memberId: true },
    }),
    db.planSlot.findMany({
      where: { item: { weekStart } },
      select: { itemId: true },
      distinct: ['itemId'],
    }),
  ])
  const placed = new Set(onDays.map((slot) => slot.itemId))
  const waiting = picks.filter(
    (pick) => (pick.recipeId !== null || pick.kind === 'recipe') && !placed.has(pick.itemId),
  )
  const breakfasts = new Set(
    (
      await db.recipeTag.findMany({
        where: {
          recipeId: { in: waiting.flatMap((pick) => pick.recipeId ?? []) },
          tag: { name: 'breakfast' },
        },
        select: { recipeId: true },
      })
    ).map((row) => row.recipeId),
  )

  const everyone = members.length === 0 ? [null] : members.map((member) => member.id)
  const open = daysOfWeek(weekStart).flatMap((date) =>
    MEALS.filter((meal) => !mealIsOver(date, meal, today, now.getHours())).map((meal): OpenMeal => {
      const there = slots.filter((slot) => slot.date.getTime() === date.getTime() && slot.meal === meal)
      // Something in the lane that belongs to nobody is there for everybody.
      const shared = there.some((slot) => slot.memberId === null)
      return {
        date,
        meal,
        lanes: shared ? [] : everyone.filter((id) => there.every((slot) => slot.memberId !== id)),
      }
    }),
  )
  const placements = placeDishes(
    waiting.map((pick) => ({
      itemId: pick.itemId,
      servings: pick.servings,
      breakfast: pick.recipeId !== null && breakfasts.has(pick.recipeId),
    })),
    open,
  )
  // Every one of these meals was empty, so each is first in its place.
  await db.planSlot.createMany({ data: placements.map((placement) => ({ ...placement, auto: true })) })
  return {
    meals: new Set(placements.map(({ date, meal }) => `${date.getTime()}:${meal}`)).size,
    dates: [...new Map(placements.map(({ date }) => [date.getTime(), date])).values()],
  }
}

/**
 * Chooses the quick adds beside generated recipes afresh for some days. What is
 * on the shopping list, or was put there by hand, stays and counts. Days gone by
 * are left alone. Returns how many servings were added.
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

  const [config, members, quickAdds, slots] = await Promise.all([
    resolveConfig(),
    listMembers(),
    listQuickAdds(),
    db.planSlot.findMany({
      where: { date: { in: coming } },
      include: { item: { include: { quickAdd: true } } },
    }),
  ])
  const people = members.filter((member) => hasGoals(member.goals))
  if (!config.plan.suggestByGoals || people.length === 0 || quickAdds.length === 0) return 0
  const recipes = await recipeMacros(slots.flatMap((slot) => slot.item.recipeId ?? []))

  const isGenerated = (slot: (typeof slots)[number]) => slot.auto && slot.item.kind !== 'quick'
  let added = 0
  for (const date of coming) {
    for (const person of people) {
      const own = slots.filter(
        (slot) => slot.memberId === person.id && slot.date.getTime() === date.getTime(),
      )
      const generated = own.some(isGenerated)
      const day = MEALS.map((meal): DayMeal => {
        const there = own.filter((slot) => slot.meal === meal)
        const { totals } = sumLane(
          there.map(({ item }) => ({
            name: item.name,
            ...(item.quickAdd !== null
              ? quickAddMacros(item.quickAdd)
              : ((item.recipeId !== null && recipes.get(item.recipeId)) || { macros: null, gap: null })),
          })),
        )
        return {
          meal,
          macros: totals,
          open:
            !isOver(date, meal) &&
            // With no figures for what is there, no telling what is short.
            (there.length === 0 || totals !== null) &&
            // Breakfast rarely has a recipe, so a quick add can be all of it.
            (meal === 'breakfast' ? generated : there.some(isGenerated)),
        }
      })
      // Once a day is enough of anything, whoever put it there.
      const had = new Set(own.map((slot) => slot.item.quickAddId))
      const sides = quickAdds
        .filter((quickAdd) => !had.has(quickAdd.id))
        .map((quickAdd) => ({ id: quickAdd.id, macros: pickMacros(quickAdd), meals: quickAdd.autoMeals }))
      for (const { id, meal } of pickSides(day, person.goals, sides)) {
        const itemId = await quickAddItem(id, date)
        if (itemId === null) continue
        await assignSlot({ itemId, date, meal, memberId: person.id, auto: true })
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
