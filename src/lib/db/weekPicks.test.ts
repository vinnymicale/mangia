import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
import type * as PicksModule from './weekPicks'
import type * as SuggestModule from './suggest'
import type * as PlanModule from './plan'
import type { db as Db } from './client'
import type { MealCell } from '@/lib/plan/meals'

let cleanup: () => void
let db: typeof Db
let picks: typeof PicksModule
let suggest: typeof SuggestModule
let plan: typeof PlanModule

beforeAll(async () => {
  const testDb = createTestDatabase()
  process.env.DATABASE_URL = testDb.url
  cleanup = testDb.cleanup
  ;({ db } = await import('./client'))
  picks = await import('./weekPicks')
  suggest = await import('./suggest')
  plan = await import('./plan')
})
beforeEach(async () => {
  await db.planItem.deleteMany()
  await db.recipe.deleteMany()
  await db.quickAdd.deleteMany()
  await db.householdMember.deleteMany()
})
afterAll(() => cleanup())

const WEEK = new Date('2026-12-21T00:00:00Z')
const NEXT = new Date('2026-12-28T00:00:00Z')
const NOW = new Date('2026-12-22T15:00:00Z')

const recipe = async (title: string, servings: number | null = 2) =>
  (await db.recipe.create({ data: { title, instructions: '', servings } })).id
const pick = async (recipeId: string, name: string, data: object = {}) =>
  (
    await db.planItem.create({
      data: { weekStart: WEEK, name, kind: 'recipe', source: 'mangia', recipeId, servings: 2, ...data },
    })
  ).id
const slot = (itemId: string) => db.planSlot.create({ data: { itemId, date: WEEK, meal: 'dinner' } })
const week = async (start = WEEK) =>
  (await plan.listWeekRecipes(start)).map(({ name, times }) => [name, times])

describe('swapPick', () => {
  it('keeps the days and how many times over it is made', async () => {
    const tacos = await pick(await recipe('Tacos'), 'Tacos', { servings: 4 })
    await slot(tacos)
    await picks.swapPick(tacos, await recipe('Stew', 6))
    expect(await week()).toEqual([['Stew', 2]])
    expect(await db.planSlot.count({ where: { itemId: tacos } })).toBe(1)
  })

  it('refuses one on the shopping list, and one already in the week', async () => {
    const stewId = await recipe('Stew')
    const listed = await pick(await recipe('Tacos'), 'Tacos', { listedAt: NOW })
    await expect(picks.swapPick(listed, stewId)).rejects.toThrow('already on the shopping list')
    await pick(stewId, 'Stew')
    const curry = await pick(await recipe('Curry'), 'Curry')
    await expect(picks.swapPick(curry, stewId)).rejects.toThrow('already in this week')
  })
})

describe('replaceWithLeftovers', () => {
  it('drops one, doubles the other and moves the days across', async () => {
    const tacos = await pick(await recipe('Tacos'), 'Tacos')
    const stew = await pick(await recipe('Stew'), 'Stew')
    await slot(tacos)
    await picks.replaceWithLeftovers(tacos, stew)
    expect(await week()).toEqual([['Stew', 2]])
    expect(await db.planSlot.count({ where: { itemId: stew } })).toBe(1)
  })

  it('changes nothing when the other cannot be doubled', async () => {
    const tacos = await pick(await recipe('Tacos'), 'Tacos')
    const stew = await pick(await recipe('Stew', null), 'Stew', { servings: null })
    await expect(picks.replaceWithLeftovers(tacos, stew)).rejects.toThrow('no serving count')
    expect(await week()).toHaveLength(2)
  })
})

/** So many dinners from Monday, then lunches. */
const first = (count: number): MealCell[] =>
  Array.from({ length: count }, (_, i) => ({ day: i % 7, meal: i < 7 ? 'dinner' : 'lunch' }))

describe('generateWeek', () => {
  const library = async (count: number) => {
    for (let i = 0; i < count; i++) await recipe(`Dish ${i}`)
  }

  it('has a recipe for each meal asked for, using what is picked already first', async () => {
    await library(8)
    await pick(await recipe('Stew'), 'Stew')
    expect(await suggest.generateWeek(WEEK, NOW, 'fill', { meals: first(7).slice(1, 5) })).toMatchObject({
      added: 3, removed: 0, meals: 4, open: 0,
    })
    expect(await week()).toHaveLength(4)
    // Those meals have something now, so asking again changes nothing.
    expect(await suggest.generateWeek(WEEK, NOW, 'fill', { meals: first(7).slice(1, 5) })).toMatchObject({ added: 0, meals: 0 })
  })

  it('cooks fewer recipes for the same meals, and enough of them for leftovers', async () => {
    await library(8)
    expect(await suggest.generateWeek(NEXT, NOW, 'fill', { meals: first(10), recipes: 7 })).toMatchObject({
      added: 7, meals: 10, open: 0,
    })
    const items = await db.planItem.findMany({ include: { slots: true } })
    expect(items.map((item) => item.slots.length).sort()).toEqual([1, 1, 1, 1, 2, 2, 2])
    await db.planItem.deleteMany()
    await db.householdMember.createMany({ data: [{ name: 'A' }, { name: 'B' }] })
    await suggest.generateWeek(NEXT, NOW, 'fill', { meals: first(2), recipes: 1 })
    expect(await week(NEXT)).toEqual([[expect.any(String), 2]])
  })

  it('has only breakfast recipes for breakfast, and says what it had nothing for', async () => {
    await library(3)
    const tag = await db.tag.upsert({ where: { name: 'breakfast' }, create: { name: 'breakfast' }, update: {} })
    const eggs = await recipe('Eggs')
    await db.recipeTag.create({ data: { recipeId: eggs, tagId: tag.id } })
    const meals: MealCell[] = [{ day: 0, meal: 'breakfast' }, { day: 5, meal: 'breakfast' }, { day: 0, meal: 'dinner' }]
    expect(await suggest.generateWeek(NEXT, NOW, 'fill', { meals })).toMatchObject({ added: 2, meals: 2, open: 1 })
    const slots = await db.planSlot.findMany({ include: { item: true } })
    expect(slots.filter((s) => s.meal === 'breakfast').map((s) => s.item.name)).toEqual(['Eggs'])
    expect(slots.filter((s) => s.meal === 'dinner').map((s) => s.item.name)).not.toContain('Eggs')
  })

  it('starts over without touching what is listed or on a day', async () => {
    await library(8)
    await pick(await recipe('Listed'), 'Listed', { listedAt: NOW })
    await slot(await pick(await recipe('Placed'), 'Placed'))
    await pick(await recipe('Loose'), 'Loose')
    expect(await suggest.generateWeek(WEEK, NOW, 'replace', { meals: first(4).slice(1) })).toMatchObject({
      added: 2, removed: 1, meals: 3,
    })
    const names = (await week()).map(([name]) => name)
    expect(names).toEqual(expect.arrayContaining(['Listed', 'Placed']))
    expect(names).not.toContain('Loose')
  })

  it('does not repeat the weeks beside it while there is a choice', async () => {
    await library(8)
    // The later week first: it counts just as much as an earlier one.
    await suggest.generateWeek(NEXT, NOW, 'fill', { meals: first(4) })
    await suggest.generateWeek(WEEK, NOW, 'fill', { meals: first(5).slice(1) })
    const all = [...(await week()), ...(await week(NEXT))].map(([name]) => name)
    expect(new Set(all).size).toBe(8)
  })

  it('comes out differently with different luck', async () => {
    await library(12)
    const once = async (luck: number[]) => {
      let i = 0
      await db.planItem.deleteMany()
      await suggest.generateWeek(WEEK, NOW, 'fill', { meals: first(4).slice(1), random: () => luck[i++ % luck.length] })
      return (await week()).map(([name]) => name).sort()
    }
    expect(await once([0.9, 0.1, 0.2, 0.3])).not.toEqual(await once([0.1, 0.2, 0.9, 0.3]))
  })
})

describe('the days of a generated week', () => {
  const EMPTY = { kcal: null, protein: null, carbs: null, fat: null, fiber: null }
  const RICE = { name: 'Rice', kcal: 205, protein: 4, carbs: 45, fat: 0.5, fiber: 0.6 }

  const setUp = async (count: number) => {
    const { createMember, setMemberGoals } = await import('./household')
    const quick = await import('./quickAdds')
    const vinny = (await createMember('Vinny')).id
    const emily = (await createMember('Emily')).id
    await setMemberGoals(vinny, { ...EMPTY, kcal: 2000, carbs: 250 })
    for (let i = 0; i < count; i++) {
      await db.recipeNutritionOverride.create({
        data: { recipeId: await recipe(`Dish ${i}`), kcal: 500, protein: 40, carbs: 30, fat: 20, fiber: 5 },
      })
    }
    return { vinny, emily, quick }
  }
  const days = async () =>
    (
      await db.planSlot.findMany({
        where: { date: { gte: NEXT } },
        include: { item: true, member: true },
        orderBy: [{ date: 'asc' }, { sortOrder: 'asc' }],
      })
    ).map((s) => ({
      day: s.date.getUTCDate(), meal: s.meal, who: s.member?.name, name: s.item.name, kind: s.item.kind,
    }))

  it('gives everyone a dinner a day, and rice only to who is short of it', async () => {
    const { vinny, quick } = await setUp(7)
    const shake = await quick.createQuickAdd({ ...EMPTY, name: 'Shake', kcal: 240, protein: 48 })
    await quick.createQuickAdd(RICE)
    await plan.assignSlot({
      itemId: (await quick.quickAddItem(shake.id, NEXT))!, date: NEXT, meal: 'dinner', memberId: vinny,
    })
    const result = await suggest.generateWeek(NEXT, NOW, 'fill')
    expect(result).toMatchObject({ added: 7, meals: 7 })

    const all = await days()
    const recipes = all.filter((slot) => slot.kind === 'recipe')
    // Vinny has the shake for that dinner, so the recipe is for Emily alone.
    expect(recipes).toHaveLength(13)
    expect(recipes.filter((s) => s.day === 28).map((s) => s.who)).toEqual(['Emily'])
    expect(recipes.every((slot) => slot.meal === 'dinner')).toBe(true)
    const rice = all.filter((slot) => slot.name === 'Rice')
    expect(rice.length).toBe(result.sides - all.filter((s) => s.name === 'Shake').length + 1)
    expect(new Set(rice.map((slot) => slot.who))).toEqual(new Set(['Vinny']))
  })

  it('has breakfast be a quick add meant for it, unless there is one already', async () => {
    const { vinny, quick } = await setUp(7)
    const shake = await quick.createQuickAdd({
      ...EMPTY, name: 'Shake', kcal: 240, protein: 48, carbs: 6, autoMeals: ['breakfast'],
    })
    await plan.assignSlot({
      itemId: (await quick.quickAddItem(shake.id, NEXT))!, date: NEXT, meal: 'breakfast', memberId: vinny,
    })
    expect(await suggest.generateWeek(NEXT, NOW, 'fill')).toMatchObject({ meals: 7, sides: 6 })
    const shakes = (await days()).filter((slot) => slot.name === 'Shake')
    expect(shakes.map((slot) => slot.day)).toEqual([28, 29, 30, 31, 1, 2, 3])
    expect(new Set(shakes.map((slot) => slot.meal))).toEqual(new Set(['breakfast']))
  })

  it('adds no quick adds when goals are switched off', async () => {
    const { quick } = await setUp(7)
    await quick.createQuickAdd(RICE)
    await db.setting.create({ data: { key: 'plan.suggestByGoals', value: 'off' } })
    try {
      expect(await suggest.generateWeek(NEXT, NOW, 'fill')).toMatchObject({ meals: 7, sides: 0 })
    } finally {
      await db.setting.deleteMany()
    }
  })

  it('starts over with what it placed itself, and keeps what was moved by hand', async () => {
    const { quick } = await setUp(14)
    await quick.createQuickAdd(RICE)
    await suggest.generateWeek(NEXT, NOW, 'fill')
    const mine = await db.planSlot.findFirstOrThrow({ where: { item: { kind: 'recipe' } }, include: { item: true } })
    await plan.moveSlot(mine.id, { date: mine.date, meal: 'lunch', memberId: mine.memberId })
    expect(await suggest.generateWeek(NEXT, NOW, 'replace')).toMatchObject({ added: 7, removed: 6 })
    const all = await days()
    expect(all.some((slot) => slot.name === mine.item.name && slot.meal === 'lunch')).toBe(true)
    const rice = all.filter((slot) => slot.name === 'Rice').map((slot) => slot.day)
    expect(new Set(rice).size).toBe(rice.length)
  })

  it('starting over fills the same dinners, whatever quick adds were on them', async () => {
    const { quick } = await setUp(14)
    await quick.createQuickAdd(RICE)
    await suggest.generateWeek(NEXT, NOW, 'fill')
    expect((await days()).some((slot) => slot.name === 'Rice' && slot.meal === 'dinner')).toBe(true)
    await suggest.generateWeek(NEXT, NOW, 'replace')
    const dinners = (await days()).filter((slot) => slot.name !== 'Rice' && slot.meal === 'dinner')
    expect(dinners).toHaveLength(14)
  })

  it('chooses quick adds again when a pick is swapped or taken out', async () => {
    const { quick } = await setUp(7)
    await quick.createQuickAdd({ ...RICE, autoMeals: ['breakfast'] })
    await suggest.generateWeek(NEXT, NOW, 'fill')
    const rice = async () => (await days()).filter((slot) => slot.name === 'Rice').length
    expect(await rice()).toBe(7)
    const [first, second] = await db.planItem.findMany({ where: { kind: 'recipe' } })
    const heavy = await recipe('Heavy')
    await db.recipeNutritionOverride.create({ data: { recipeId: heavy, kcal: 1500, carbs: 200 } })
    await picks.swapPick(first.id, heavy, NOW)
    expect(await rice()).toBe(6)
    await picks.removePick(second.id, NOW)
    expect(await rice()).toBe(5)
  })

  it('makes more of a dish for who needs it, and shops for that much', async () => {
    const { vinny, emily } = await setUp(7)
    await suggest.generateWeek(NEXT, NOW, 'fill')
    const [item] = await db.planItem.findMany({ include: { slots: true } })
    expect(item).toMatchObject({ servings: 3, extra: 1 })
    const portion = (id: string) => item.slots.find((slot) => slot.memberId === id)!
    expect([portion(vinny).servings, portion(emily).servings]).toEqual([2, 1])
    // Three servings are still one night, half as much again to buy.
    const [pick] = await plan.listWeekRecipes(NEXT)
    expect(pick).toMatchObject({ times: 1.5, nights: 1, extra: 1 })

    // By hand: an even split needs no more, and one bite more needs a fourth.
    await plan.setSlotServings(portion(vinny).id, 1.5)
    await plan.setSlotServings(portion(emily).id, 1.5)
    expect(await db.planItem.findUnique({ where: { id: item.id } })).toMatchObject({ servings: 3 })
    await plan.setSlotServings(portion(emily).id, 2)
    expect(await db.planItem.findUnique({ where: { id: item.id } })).toMatchObject({ servings: 4, extra: 2 })
    await plan.setSlotServings(portion(emily).id, 0.5)
    expect(await db.planItem.findUnique({ where: { id: item.id } })).toMatchObject({ servings: 2, extra: 0 })
  })

  describe('with some of it decided first', () => {
    const row = (about: object) => ({
      itemId: null, quickAddId: null, recipeId: null, name: 'x', meal: 'dinner' as const, cells: {}, ...about,
    })
    const EVERY = [0, 1, 2, 3, 4, 5, 6]
    const generate = (rows: ReturnType<typeof row>[], mode: 'fill' | 'replace' = 'fill', removed: { itemId: string; meal: 'dinner' }[] = []) =>
      suggest.generateWeek(NEXT, NOW, mode, { preplan: { rows, removed } })
    const on = async (name: string) =>
      (await days()).filter((slot) => slot.name === name).map((slot) => `${slot.day} ${slot.meal} ${slot.who}`)

    it('gives a shake to who has one, and never to anybody else', async () => {
      const { vinny, emily, quick } = await setUp(14)
      const { setMemberGoals } = await import('./household')
      await setMemberGoals(emily, { ...EMPTY, kcal: 2000, carbs: 250 })
      const { id } = await quick.createQuickAdd({ ...RICE, name: 'Shake', autoMeals: ['breakfast'] })
      await generate([row({ quickAddId: id, meal: 'breakfast', cells: { [vinny]: EVERY, [emily]: [2] } })])
      const shakes = await on('Shake')
      expect(shakes.filter((slot) => slot.endsWith('Vinny'))).toHaveLength(7)
      expect(shakes.filter((slot) => slot.endsWith('Emily'))).toEqual(['30 breakfast Emily'])

      // Neither a swap nor another week's worth of recipes changes that.
      const [first] = await db.planItem.findMany({ where: { kind: 'recipe' } })
      await picks.removePick(first.id, NOW)
      await suggest.generateWeek(NEXT, NOW, 'replace')
      expect(await on('Shake')).toEqual(shakes)
    })

    it('cooks one dinner fewer for a night out, and moves what was there', async () => {
      const { vinny, emily } = await setUp(14)
      await suggest.generateWeek(NEXT, NOW, 'fill')
      const cells = { [vinny]: [4], [emily]: [4] }
      expect(await generate([row({ name: 'Dinner out', cells })], 'replace')).toMatchObject({ added: 6, meals: 6 })
      expect((await days()).filter((slot) => slot.day === 1).map((slot) => slot.name)).toEqual(['Dinner out', 'Dinner out'])
    })

    it('puts a chosen recipe on its days, makes enough, and keeps it when starting over', async () => {
      const { vinny, emily } = await setUp(14)
      const recipeId = await recipe('Chili')
      await generate([row({ name: 'Chili', recipeId, cells: { [vinny]: [0, 1], [emily]: [0] } })])
      const item = await db.planItem.findFirstOrThrow({ where: { recipeId } })
      expect(item).toMatchObject({ servings: 4, settled: true })
      await suggest.generateWeek(NEXT, NOW, 'replace')
      expect(await on('Chili')).toEqual(expect.arrayContaining(['28 dinner Vinny', '28 dinner Emily', '29 dinner Vinny']))
      // Taken out again.
      await generate([], 'replace', [{ itemId: item.id, meal: 'dinner' }])
      expect(await db.planItem.count({ where: { id: item.id } })).toBe(0)
    })

    it('starts the next week from the same habits', async () => {
      const { vinny, emily, quick } = await setUp(7)
      const { listPreplan } = await import('./preplan')
      const { id } = await quick.createQuickAdd({ ...RICE, name: 'Shake', autoMeals: ['breakfast'] })
      await generate([row({ quickAddId: id, name: 'Shake', meal: 'breakfast', cells: { [vinny]: EVERY, [emily]: [] } })])
      expect(await listPreplan(NEXT, NOW)).toMatchObject([{ name: 'Shake', was: 'breakfast', cells: { [vinny]: EVERY } }])
      const later = new Date('2027-01-04T00:00:00Z')
      expect(await listPreplan(later, NOW)).toEqual([
        { itemId: null, was: null, quickAddId: id, recipeId: null, name: 'Shake', meal: 'breakfast', cells: { [vinny]: EVERY, [emily]: [] } },
      ])
    })

    it('puts what was decided on the shopping list, unless it is always there', async () => {
      const { vinny, quick } = await setUp(7)
      const { listWeekSides } = await import('./shoppingList')
      const bar = await quick.createQuickAdd({ ...RICE, name: 'Bar', autoMeals: [] })
      const shake = await quick.createQuickAdd({ ...RICE, name: 'Shake', autoMeals: [], staple: true })
      await generate([bar, shake].map(({ id }) => row({ quickAddId: id, meal: 'breakfast', cells: { [vinny]: [0, 1] } })))
      expect(await listWeekSides(NEXT, NOW)).toMatchObject([{ name: 'Bar', servings: 2 }])
    })
  })

  it('lists snacks apart, by what there is to buy, whoever put them on a day', async () => {
    const list = await import('./shoppingList')
    const { addStaple } = await import('./staples')
    const { vinny, quick } = await setUp(0)
    const apple = await quick.createQuickAdd({ ...EMPTY, name: 'Apple + butter', buy: 'apples, almond butter, salt' })
    await addStaple('salt')
    await plan.assignSlot({
      itemId: (await quick.quickAddItem(apple.id, NEXT))!, date: NEXT, meal: 'snack', memberId: vinny,
    })
    const lines = async () =>
      (await list.getShoppingList()).map((i) => [i.manualText, i.quantity, i.snack])
    await list.addWeekToList(NEXT, NOW)
    expect(await lines()).toEqual([['apples', 1, true], ['almond butter', 1, true]])
    await list.addSnack(apple.id)
    expect((await lines()).slice(0, 2)).toEqual([['apples', 2, true], ['almond butter', 2, true]])
    await list.clearList()
    await list.addWeekToList(NEXT, NOW)
    expect(await lines()).toHaveLength(2)
    await db.pantryStaple.deleteMany()
    await list.clearList()
  })

  it('shops for generated quick adds once, and never for staples or ones put there by hand', async () => {
    const list = await import('./shoppingList')
    const { vinny, quick } = await setUp(7)
    await quick.createQuickAdd(RICE)
    const oil = await quick.createQuickAdd({ ...RICE, name: 'Pasta', staple: true })
    const shake = await quick.createQuickAdd({ ...EMPTY, name: 'Shake', kcal: 240, protein: 48 })
    await plan.assignSlot({
      itemId: (await quick.quickAddItem(shake.id, NEXT))!, date: NEXT, meal: 'breakfast', memberId: vinny,
    })
    await suggest.generateWeek(NEXT, NOW, 'fill')
    expect((await days()).some((slot) => slot.name === 'Pasta')).toBe(true)

    const typed = async () =>
      (await list.getShoppingList()).filter((i) => i.manualText).map((i) => [i.manualText, i.quantity, i.unit])
    const wanted = (await days()).filter((slot) => slot.name === 'Rice').length
    const shakes = (await days()).filter((slot) => slot.name === 'Shake').length - 1
    const expected = expect.arrayContaining([['Rice', wanted, 'serving']])
    await list.addWeekToList(NEXT, NOW)
    expect(await typed()).toEqual(expected)
    expect(await typed()).toHaveLength(shakes > 0 ? 2 : 1)
    await list.addWeekToList(NEXT, NOW)
    expect(await typed()).toEqual(expected)

    // Cleared unbought, it can be put back.
    await list.clearList()
    await list.addWeekToList(NEXT, NOW)
    expect(await typed()).toEqual(expected)
    await list.clearList()

    expect((await quick.updateQuickAdd(oil.id, { ...RICE, name: 'Pasta' }))?.staple).toBe(true)
  })
})

it('counts a planned shake towards the goals', async () => {
  const { createMember, setMemberGoals } = await import('./household')
  const { createQuickAdd, quickAddItem } = await import('./quickAdds')
  const member = await createMember('Vinny')
  const empty = { kcal: null, protein: null, carbs: null, fat: null, fiber: null }
  await recipe('Dish')
  const score = async () => {
    const shop = await suggest.getShopSuggestions(WEEK, NOW)
    return { goals: shop.goals, reasons: shop.suggestions[0].reasons }
  }
  expect((await score()).goals).toBe(false)
  await setMemberGoals(member.id, { ...empty, protein: 100 })
  await db.recipeNutritionOverride.create({
    data: { recipeId: (await db.recipe.findFirstOrThrow()).id, protein: 32 },
  })
  expect((await score()).reasons).toEqual(['Not cooked yet'])
  const shake = await createQuickAdd({ name: 'Shake', ...empty, protein: 48 })
  const itemId = (await quickAddItem(shake.id, WEEK))!
  await db.planSlot.create({ data: { itemId, date: WEEK, meal: 'breakfast', memberId: member.id } })
  expect((await score()).reasons).toEqual(["Fits Vinny's goals: 32 g protein"])

  // Switched off, it ranks as if nobody had any, but still knows they exist.
  const { applySettings } = await import('@/lib/config')
  await applySettings({ 'plan.suggestByGoals': 'off' })
  const off = await suggest.getShopSuggestions(WEEK, NOW)
  expect(off).toMatchObject({ goals: false, goalsSet: true })
  expect(off.suggestions[0]).toMatchObject({ reasons: ['Not cooked yet'] })
  await expect(applySettings({ 'plan.suggestByGoals': 'maybe' })).rejects.toThrow('on or off')
})
