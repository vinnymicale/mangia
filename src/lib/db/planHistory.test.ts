import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
import { laneKey, slotKey } from '@/lib/plan/dates'

const testDb = createTestDatabase()
process.env.DATABASE_URL = testDb.url
afterAll(() => testDb.cleanup())

let db: typeof import('./client').db
let plan: typeof import('./plan')
let history: typeof import('./planHistory')
let quick: typeof import('./quickAdds')

beforeAll(async () => {
  ;({ db } = await import('./client'))
  plan = await import('./plan')
  history = await import('./planHistory')
  quick = await import('./quickAdds')
})

beforeEach(async () => {
  await db.planItem.deleteMany()
  await db.quickAdd.deleteMany()
  await db.planWeekInfo.deleteMany()
  await db.householdMember.deleteMany()
  await db.recipe.deleteMany()
})

const day = (text: string) => new Date(`${text}T00:00:00Z`)
const OLD = day('2026-11-23')
const OLD_TUE = day('2026-11-24')
const NOW = day('2026-12-30')
const THIS = day('2026-12-28')
const THIS_TUE = day('2026-12-29')
const SHAKE = { name: 'Protein shake', kcal: 160, protein: 30, carbs: 4, fat: 3, fiber: 0 }

const add = (weekStart: Date, name: string, extra: object = {}) =>
  plan.createPlanItem({ weekStart, name, kind: 'manual', source: 'manual', ...extra })
const past = (options: object = {}) => history.listPastWeeks(NOW, { limit: 10, ...options })
const names = async (options: object = {}) =>
  (await past(options)).weeks.map((week) => week.entries.map((entry) => entry.name))
const week = async (from: Date) => (await plan.listPlanWeeks(from, 1))[0]

async function place(quickAddId: string, date: Date, memberId: string | null = null) {
  const itemId = (await quick.quickAddItem(quickAddId, date))!
  return plan.assignSlot({ itemId, date, meal: 'breakfast', memberId })
}

describe('past weeks', () => {
  it('lists earlier weeks newest first, without groceries or this week', async () => {
    await add(OLD, 'Ragù')
    await add(OLD, 'Blueberries', { kind: 'grocery' })
    await add(day('2026-12-21'), 'Chili')
    await add(THIS, 'Tacos')
    expect(await names()).toEqual([['Chili'], ['Ragù']])
  })

  it('finds a week by what was in it or what it was called', async () => {
    await add(OLD, 'Ragù')
    await add(day('2026-12-21'), 'Chili')
    await history.setWeekInfo(OLD, { name: ' Easy week ' })
    expect(await names({ query: 'chil' })).toEqual([['Chili']])
    expect(await names({ query: 'easy' })).toEqual([['Ragù']])
    expect(await names({ query: 'curry' })).toEqual([])
  })

  it('shows favorites only, this week included', async () => {
    await add(OLD, 'Ragù')
    await add(day('2026-12-21'), 'Chili')
    await add(THIS, 'Tacos')
    await history.setWeekInfo(OLD, { favorite: true })
    await history.setWeekInfo(THIS_TUE, { favorite: true })
    expect(await names({ favorites: true })).toEqual([['Tacos'], ['Ragù']])
  })

  it('keeps the name when only the favorite changes, and shows both on the week', async () => {
    await history.setWeekInfo(OLD, { name: 'Easy week' })
    await history.setWeekInfo(OLD, { favorite: true })
    expect(await week(OLD)).toMatchObject({ name: 'Easy week', favorite: true })
    await history.setWeekInfo(OLD, { name: '  ' })
    expect(await week(OLD)).toMatchObject({ name: null, favorite: true })
  })

  it('says when there are more', async () => {
    await add(OLD, 'Ragù')
    await add(day('2026-12-21'), 'Chili')
    const { weeks, more } = await past({ limit: 1 })
    expect([weeks.length, more]).toEqual([1, true])
  })
})

describe('copyWeek', () => {
  const copy = async (days: boolean) =>
    history.copyWeek({
      from: OLD,
      to: THIS,
      days,
      itemIds: (await db.planItem.findMany({ where: { weekStart: OLD } })).map((item) => item.id),
    })

  it('copies only the entries, leaving quick adds and groceries', async () => {
    const ragu = await add(OLD, 'Ragù', { servings: 3 })
    await add(OLD, 'Blueberries', { kind: 'grocery' })
    await plan.assignSlot({ itemId: ragu.id, date: OLD_TUE, meal: 'dinner' })
    await place((await quick.createQuickAdd(SHAKE)).id, OLD_TUE)

    expect(await copy(false)).toEqual({ recipes: 1, meals: 0 })
    const { pool, slots } = await week(THIS)
    expect(pool.map(({ name, servings }) => [name, servings])).toEqual([['Ragù', 3]])
    expect(slots).toEqual({})
    // Copied, not moved.
    expect((await week(OLD)).pool).toHaveLength(2)
  })

  it('copies the days for the same people, in order, once', async () => {
    const member = await db.householdMember.create({ data: { name: 'Emily' } })
    const main = await add(OLD, 'Ragù')
    const side = await add(OLD, 'Salad')
    for (const itemId of [side.id, main.id]) {
      await plan.assignSlot({ itemId, date: OLD_TUE, meal: 'dinner', memberId: member.id })
    }
    await place((await quick.createQuickAdd(SHAKE)).id, OLD_TUE, member.id)

    expect(await copy(true)).toEqual({ recipes: 2, meals: 3 })
    expect(await copy(true)).toEqual({ recipes: 0, meals: 0 })
    const { slots, pool } = await week(THIS)
    expect(slots[slotKey(THIS_TUE, 'dinner', member.id)].map((s) => s.name)).toEqual(['Salad', 'Ragù'])
    expect(slots[slotKey(THIS_TUE, 'breakfast', member.id)].map((s) => s.name)).toEqual(['Protein shake'])
    expect(pool).toHaveLength(2)
  })

  it('uses what the week already has, and copies a recipe planned twice as two', async () => {
    await add(OLD, 'Ragù')
    await add(OLD, 'Ragù')
    await add(THIS, 'ragù ')
    expect(await copy(false)).toEqual({ recipes: 1, meals: 0 })
    expect((await week(THIS)).pool).toHaveLength(2)
  })

  it('keeps the name of a recipe that was deleted', async () => {
    const recipe = await db.recipe.create({ data: { title: 'Ragù' } })
    await add(OLD, 'Ragù', { kind: 'recipe', source: 'mangia', recipeId: recipe.id })
    await db.recipe.delete({ where: { id: recipe.id } })
    await copy(false)
    expect((await week(THIS)).pool[0]).toMatchObject({ name: 'Ragù', recipeId: null })
  })

  it('asks for the ingredients again', async () => {
    const item = await add(OLD, 'Ragù')
    await db.planItem.update({ where: { id: item.id }, data: { listedAt: NOW } })
    await copy(false)
    expect(await db.planItem.findFirst({ where: { weekStart: THIS } })).toMatchObject({ listedAt: null })
  })

  it('ignores entries of another week', async () => {
    const other = await add(day('2026-12-21'), 'Chili')
    expect(
      await history.copyWeek({ from: OLD, to: THIS, itemIds: [other.id], days: true }),
    ).toEqual({ recipes: 0, meals: 0 })
  })
})

describe('quick adds', () => {
  it('fills many days from one hidden entry a week', async () => {
    const shake = await quick.createQuickAdd(SHAKE)
    await place(shake.id, THIS)
    await place(shake.id, THIS_TUE)
    const { pool, slots } = await week(THIS)
    expect(pool).toEqual([])
    expect(Object.keys(slots)).toHaveLength(2)
    expect(await db.planItem.count()).toBe(1)
  })

  it('leaves the days alone when it is deleted', async () => {
    const shake = await quick.createQuickAdd(SHAKE)
    await place(shake.id, THIS)
    await quick.deleteQuickAdd(shake.id)
    expect(await quick.listQuickAdds()).toEqual([])
    expect(await quick.quickAddItem(shake.id, THIS)).toBeNull()
    const { slots, macros } = await week(THIS)
    expect(slots[slotKey(THIS, 'breakfast')][0].name).toBe('Protein shake')
    expect(macros[laneKey(THIS)].totals?.protein).toBe(30)
  })

  it('is never taken for a recipe of the same name', async () => {
    const recipe = await db.recipe.create({ data: { title: 'Protein shake' } })
    await place((await quick.createQuickAdd(SHAKE)).id, THIS)
    expect(await plan.listWeekRecipes(THIS)).toEqual([])
    expect((await plan.plannedWeeks([recipe], THIS)).size).toBe(0)
    expect((await week(THIS)).slots[slotKey(THIS, 'breakfast')][0].recipeHref).toBeNull()
  })
})

describe('daily macros', () => {
  const override = { create: { kcal: 600, protein: 40, carbs: 50, fat: 20, fiber: 0 } }

  it('adds up each person apart, one serving a slot', async () => {
    const [emily, vinny] = await Promise.all(
      ['Emily', 'Vinny'].map((name) => db.householdMember.create({ data: { name } })),
    )
    const recipe = await db.recipe.create({
      data: { title: 'Ragù', servings: 4, nutritionOverride: override },
    })
    const item = await add(THIS, 'Ragù', { recipeId: recipe.id, servings: 4 })
    for (const memberId of [emily.id, vinny.id]) {
      await plan.assignSlot({ itemId: item.id, date: THIS, meal: 'dinner', memberId })
    }
    await place((await quick.createQuickAdd(SHAKE)).id, THIS, vinny.id)

    const { macros } = await week(THIS)
    expect(macros[laneKey(THIS, emily.id)].totals?.kcal).toBe(600)
    expect(macros[laneKey(THIS, vinny.id)]).toEqual({
      totals: { kcal: 760, protein: 70, carbs: 54, fat: 23, fiber: 0 },
      gaps: [],
    })
    expect(macros[laneKey(THIS_TUE, vinny.id)]).toBeUndefined()
  })

  it('divides a recipe by its servings, and will not guess without them', async () => {
    const rice = await db.ingredient.create({
      data: {
        name: 'rice',
        nutrition: { create: { kcal: 350, protein: 7, carbs: 80, fat: 1, fiber: 1, source: 'usda' } },
      },
    })
    const make = (title: string, servings: number | null) =>
      db.recipe.create({
        data: {
          title,
          servings,
          ingredients: {
            create: { ingredientId: rice.id, quantity: 400, unit: 'gram', rawText: '400 g rice', sortOrder: 0 },
          },
        },
      })
    await make('Pilaf', 4)
    await make('Congee', null)
    for (const name of ['Pilaf', 'Congee', 'Pizza']) {
      // Typed names: Pilaf and Congee count as the recipes they name.
      const item = await add(THIS, name)
      await plan.assignSlot({ itemId: item.id, date: THIS, meal: 'dinner' })
    }
    const lane = (await week(THIS)).macros[laneKey(THIS)]
    expect(lane.totals?.kcal).toBeCloseTo(350)
    expect(lane.gaps).toEqual([
      { name: 'Congee', reason: 'no serving count' },
      { name: 'Pizza', reason: 'no recipe' },
    ])
  })
})
