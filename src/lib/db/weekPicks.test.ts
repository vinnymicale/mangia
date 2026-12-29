import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
import type * as PicksModule from './weekPicks'
import type * as SuggestModule from './suggest'
import type * as PlanModule from './plan'
import type { db as Db } from './client'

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
  await db.weekTarget.deleteMany()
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

describe('generateWeek', () => {
  const library = async (count: number) => {
    for (let i = 0; i < count; i++) await recipe(`Dish ${i}`)
  }

  it('fills the places left, counting a doubled recipe as two', async () => {
    await library(8)
    await plan.setWeekTarget(WEEK, 5)
    await pick(await recipe('Stew'), 'Stew', { servings: 4 })
    expect(await suggest.generateWeek(WEEK, NOW, 'fill')).toEqual({ added: 3, removed: 0 })
    expect(await week()).toHaveLength(4)
    expect(await suggest.generateWeek(WEEK, NOW, 'fill')).toEqual({ added: 0, removed: 0 })
  })

  it('starts over without touching what is listed or on a day', async () => {
    await library(8)
    await plan.setWeekTarget(WEEK, 4)
    await pick(await recipe('Listed'), 'Listed', { listedAt: NOW })
    await slot(await pick(await recipe('Placed'), 'Placed'))
    await pick(await recipe('Loose'), 'Loose')
    expect(await suggest.generateWeek(WEEK, NOW, 'replace')).toEqual({ added: 2, removed: 1 })
    const names = (await week()).map(([name]) => name)
    expect(names).toEqual(expect.arrayContaining(['Listed', 'Placed']))
    expect(names).not.toContain('Loose')
  })

  it('does not repeat the weeks beside it while there is a choice', async () => {
    await library(8)
    await plan.setWeekTarget(WEEK, 4)
    await plan.setWeekTarget(NEXT, 4)
    // The later week first: it counts just as much as an earlier one.
    await suggest.generateWeek(NEXT, NOW, 'fill')
    await suggest.generateWeek(WEEK, NOW, 'fill')
    const all = [...(await week()), ...(await week(NEXT))].map(([name]) => name)
    expect(new Set(all).size).toBe(8)
  })

  it('comes out differently with different luck', async () => {
    await library(12)
    await plan.setWeekTarget(WEEK, 3)
    const once = async (luck: number[]) => {
      let i = 0
      await db.planItem.deleteMany()
      await suggest.generateWeek(WEEK, NOW, 'fill', () => luck[i++ % luck.length])
      return (await week()).map(([name]) => name).sort()
    }
    expect(await once([0.9, 0.1, 0.2, 0.3])).not.toEqual(await once([0.1, 0.2, 0.9, 0.3]))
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
