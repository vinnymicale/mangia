import { db } from './client'
import { deletePlanItem } from './plan'
import { balanceDays, generatedDates } from './weekDays'

/**
 * Changes of mind about a week's recipes. Only before they are on the shopping
 * list: after that, some of it may already be in the fridge.
 */

/** Why a change was refused, in words for the cook. */
export class PickError extends Error {}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0]

async function changeable(tx: Tx, id: string) {
  const item = await tx.planItem.findUnique({
    where: { id },
    include: { recipe: { select: { title: true, servings: true } } },
  })
  if (item === null || item.recipe === null) throw new PickError('That recipe is no longer in this week.')
  if (item.listedAt !== null) throw new PickError(`${item.recipe.title} is already on the shopping list.`)
  return { ...item, recipe: item.recipe }
}

/** Puts another recipe in a pick's place, on the same days and made as many times over. */
export async function swapPick(id: string, recipeId: string, now = new Date()): Promise<void> {
  await db.$transaction(async (tx) => {
    const item = await changeable(tx, id)
    const recipe = await tx.recipe.findUnique({
      where: { id: recipeId },
      select: { title: true, servings: true },
    })
    if (recipe === null) throw new PickError('That recipe is no longer here.')
    const already = await tx.planItem.count({ where: { weekStart: item.weekStart, recipeId, id: { not: id } } })
    if (already > 0) throw new PickError(`${recipe.title} is already in this week.`)

    const times =
      item.servings && item.recipe.servings ? (item.servings - item.extra) / item.recipe.servings : 1
    // Portions were for the other dish. Balancing picks them again.
    await tx.planSlot.updateMany({ where: { itemId: id }, data: { servings: 1 } })
    await tx.planItem.update({
      where: { id },
      data: {
        recipeId,
        name: recipe.title,
        extra: 0,
        servings: recipe.servings === null ? null : Math.max(1, Math.round(recipe.servings * times)),
      },
    })
  })
  await balanceDays(await generatedDates(id), now)
}

/**
 * Drops one pick and makes that much more of another, to eat as leftovers. The
 * days the dropped one was on become days for the leftovers.
 */
export async function replaceWithLeftovers(id: string, fromId: string, now = new Date()): Promise<void> {
  if (id === fromId) throw new PickError('Choose a different recipe to make more of.')
  const dates = await generatedDates(id)
  await db.$transaction(async (tx) => {
    const dropped = await changeable(tx, id)
    const doubled = await changeable(tx, fromId)
    if (doubled.weekStart.getTime() !== dropped.weekStart.getTime()) {
      throw new PickError('Those are in different weeks.')
    }
    if (doubled.recipe.servings === null) {
      throw new PickError(`${doubled.recipe.title} has no serving count, so it cannot be doubled.`)
    }
    const batches =
      dropped.servings && dropped.recipe.servings
        ? Math.max(1, Math.floor((dropped.servings - dropped.extra) / dropped.recipe.servings))
        : 1
    await tx.planItem.update({
      where: { id: fromId },
      data: {
        servings: (doubled.servings ?? doubled.recipe.servings) + doubled.recipe.servings * batches,
      },
    })
    // Before the delete, which would take the days with it.
    await tx.planSlot.updateMany({ where: { itemId: id }, data: { itemId: fromId } })
    await tx.planItem.delete({ where: { id } })
  })
  await balanceDays(dates, now)
}

/** Takes an entry off the week, and the quick adds chosen to go with it. */
export async function removePick(id: string, now = new Date()): Promise<void> {
  const dates = await generatedDates(id)
  await deletePlanItem(id)
  await balanceDays(dates, now)
}
