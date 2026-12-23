import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
import { slotKey } from '@/lib/plan/dates'
import type * as PlanModule from './plan'
import type { db as Db } from './client'

let cleanup: () => void
let db: typeof Db
let listPlanWeeks: typeof PlanModule.listPlanWeeks
let createPlanItem: typeof PlanModule.createPlanItem
let deletePlanItem: typeof PlanModule.deletePlanItem
let assignSlot: typeof PlanModule.assignSlot
let moveSlot: typeof PlanModule.moveSlot
let deleteSlot: typeof PlanModule.deleteSlot
let clearDay: typeof PlanModule.clearDay
let clearWindow: typeof PlanModule.clearWindow
let importPlanItems: typeof PlanModule.importPlanItems
let setPlanItemServings: typeof PlanModule.setPlanItemServings
let fillMeal: typeof PlanModule.fillMeal

const W1 = new Date('2026-11-23T00:00:00Z')
const W2 = new Date('2026-11-30T00:00:00Z')
const W3 = new Date('2026-12-07T00:00:00Z')
const MON = W1
const TUE = new Date('2026-11-24T00:00:00Z')

beforeAll(() => {
  const testDb = createTestDatabase()
  process.env.DATABASE_URL = testDb.url
  cleanup = testDb.cleanup
})

beforeAll(async () => {
  ;({
    listPlanWeeks,
    createPlanItem,
    deletePlanItem,
    assignSlot,
    moveSlot,
    deleteSlot,
    clearDay,
    clearWindow,
    importPlanItems,
    setPlanItemServings,
    fillMeal,
  } = await import('./plan'))
  ;({ db } = await import('./client'))
})

beforeEach(async () => {
  await db.planSlot.deleteMany()
  await db.planItem.deleteMany()
  await db.householdMember.deleteMany()
  await db.recipe.deleteMany()
})

afterAll(() => cleanup())

describe('plan pool', () => {
  it('groups pool items by week start', async () => {
    await createPlanItem({ weekStart: W1, name: 'Ragù', kind: 'manual', source: 'manual' })
    await createPlanItem({ weekStart: W2, name: 'Chili', kind: 'manual', source: 'manual' })
    const weeks = await listPlanWeeks(W1, 2)
    expect(weeks.map((w) => w.pool.map((i) => i.name))).toEqual([['Ragù'], ['Chili']])
  })

  it('shows the live recipe title, not the stored copy', async () => {
    const recipe = await db.recipe.create({ data: { title: 'Old Name' } })
    await createPlanItem({
      weekStart: W1,
      name: 'Old Name',
      kind: 'recipe',
      source: 'mangia',
      recipeId: recipe.id,
    })
    await db.recipe.update({ where: { id: recipe.id }, data: { title: 'New Name' } })
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool[0].name).toBe('New Name')
  })

  it('keeps the item when its recipe is deleted', async () => {
    const recipe = await db.recipe.create({ data: { title: 'Doomed' } })
    await createPlanItem({
      weekStart: W1,
      name: 'Doomed',
      kind: 'recipe',
      source: 'mangia',
      recipeId: recipe.id,
    })
    await db.recipe.delete({ where: { id: recipe.id } })
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool).toHaveLength(1)
    expect(week.pool[0].name).toBe('Doomed')
    expect(week.pool[0].recipeId).toBeNull()
  })

  it('deletes an item and its slots', async () => {
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Ragù',
      kind: 'manual',
      source: 'manual',
    })
    await assignSlot({ itemId: item.id, date: MON, meal: 'dinner' })
    await deletePlanItem(item.id)
    expect(await db.planSlot.count()).toBe(0)
  })
})

describe('plan slots', () => {
  it('appends a second entry to an occupied slot', async () => {
    const a = await createPlanItem({
      weekStart: W1,
      name: 'Main',
      kind: 'manual',
      source: 'manual',
    })
    const b = await createPlanItem({
      weekStart: W1,
      name: 'Side',
      kind: 'manual',
      source: 'manual',
    })
    await assignSlot({ itemId: a.id, date: MON, meal: 'dinner' })
    await assignSlot({ itemId: b.id, date: MON, meal: 'dinner' })
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.slots[slotKey(MON, 'dinner')].map((s) => s.name)).toEqual(['Main', 'Side'])
  })

  it('normalizes an assignment date to UTC midnight', async () => {
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Ragù',
      kind: 'manual',
      source: 'manual',
    })
    await assignSlot({ itemId: item.id, date: new Date('2026-11-23T19:30:00Z'), meal: 'lunch' })
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.slots[slotKey(MON, 'lunch')]).toHaveLength(1)
  })

  it('moves a slot entry to another day and meal', async () => {
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Ragù',
      kind: 'manual',
      source: 'manual',
    })
    const slot = await assignSlot({ itemId: item.id, date: MON, meal: 'dinner' })
    await moveSlot(slot.id, { date: TUE, meal: 'breakfast' })
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.slots[slotKey(MON, 'dinner')]).toBeUndefined()
    expect(week.slots[slotKey(TUE, 'breakfast')].map((s) => s.name)).toEqual(['Ragù'])
  })

  it('deletes a single slot entry and leaves the pool item', async () => {
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Ragù',
      kind: 'manual',
      source: 'manual',
    })
    const slot = await assignSlot({ itemId: item.id, date: MON, meal: 'dinner' })
    await deleteSlot(slot.id)
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.slots[slotKey(MON, 'dinner')]).toBeUndefined()
    expect(week.pool).toHaveLength(1)
  })

  it('clears one day and leaves the rest of the week and the pool alone', async () => {
    const a = await createPlanItem({
      weekStart: W1,
      name: 'Monday',
      kind: 'manual',
      source: 'manual',
    })
    const b = await createPlanItem({
      weekStart: W1,
      name: 'Tuesday',
      kind: 'manual',
      source: 'manual',
    })
    await assignSlot({ itemId: a.id, date: MON, meal: 'dinner' })
    await assignSlot({ itemId: b.id, date: TUE, meal: 'dinner' })
    expect(await clearDay(MON)).toBe(1)
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.slots[slotKey(MON, 'dinner')]).toBeUndefined()
    expect(week.slots[slotKey(TUE, 'dinner')]).toHaveLength(1)
    expect(week.pool).toHaveLength(2)
  })

  it('clears every slot in the window and leaves the pool alone', async () => {
    const a = await createPlanItem({ weekStart: W1, name: 'A', kind: 'manual', source: 'manual' })
    const b = await createPlanItem({ weekStart: W2, name: 'B', kind: 'manual', source: 'manual' })
    const c = await createPlanItem({ weekStart: W3, name: 'C', kind: 'manual', source: 'manual' })
    await assignSlot({ itemId: a.id, date: MON, meal: 'dinner' })
    await assignSlot({ itemId: b.id, date: W2, meal: 'dinner' })
    await assignSlot({ itemId: c.id, date: W3, meal: 'dinner' })
    expect(await clearWindow(W1, 2)).toBe(2)
    expect(await db.planSlot.count()).toBe(1)
    expect(await db.planItem.count()).toBe(3)
  })

  // Review Focus 5: the clear buttons must never be dead.
  it('clears an empty day without failing', async () => {
    expect(await clearDay(MON)).toBe(0)
  })

  it('clears an empty window without failing', async () => {
    expect(await clearWindow(W1, 2)).toBe(0)
  })
})

describe('importPlanItems', () => {
  // Review Focus 3: dedupe on (weekStart, name, source).
  it('updates quantity on re-import rather than duplicating', async () => {
    await importPlanItems(W1, [{ name: 'Blueberries', quantity: 1, kind: 'grocery' }])
    const result = await importPlanItems(W1, [{ name: 'Blueberries', quantity: 3, kind: 'grocery' }])
    expect(result).toEqual({ created: 0, updated: 1 })
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool).toHaveLength(1)
    expect(week.pool[0].quantity).toBe(3)
  })

  it('collapses a name repeated inside one payload', async () => {
    const result = await importPlanItems(W1, [
      { name: 'Blueberries', quantity: 1, kind: 'grocery' },
      { name: 'Blueberries', quantity: 2, kind: 'grocery' },
    ])
    expect(result.created).toBe(1)
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool).toHaveLength(1)
    expect(week.pool[0].quantity).toBe(2)
  })

  it('does not touch a hand-typed item with the same name', async () => {
    await createPlanItem({ weekStart: W1, name: 'Chili', kind: 'manual', source: 'manual' })
    await importPlanItems(W1, [{ name: 'Chili', quantity: 1, kind: 'meal' }])
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool).toHaveLength(2)
  })

  it('imports into the week it is given, not the current one', async () => {
    await importPlanItems(W2, [{ name: 'Blueberries', quantity: 1, kind: 'grocery' }])
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool).toHaveLength(0)
  })
})

describe('servings', () => {
  it('reports nothing used before anything is planned', async () => {
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Fusilli',
      kind: 'manual',
      source: 'manual',
      servings: 2,
    })
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool[0]).toMatchObject({ id: item.id, servings: 2, servingsUsed: 0 })
  })

  it('counts one serving used per slot the item fills', async () => {
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Fusilli',
      kind: 'manual',
      source: 'manual',
      servings: 2,
    })
    await assignSlot({ itemId: item.id, date: MON, meal: 'dinner' })
    await assignSlot({ itemId: item.id, date: TUE, meal: 'lunch' })
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool[0].servingsUsed).toBe(2)
  })

  it('counts slots planned outside the window the item was pooled in', async () => {
    // Pooled in week 1, eaten in week 2: the list still has to show the
    // serving as gone, or the cook plans it twice.
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Fusilli',
      kind: 'manual',
      source: 'manual',
      servings: 2,
    })
    await assignSlot({ itemId: item.id, date: new Date('2026-12-01T00:00:00Z'), meal: 'dinner' })
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool[0].servingsUsed).toBe(1)
  })

  it('counts each item separately across several weeks', async () => {
    const a = await createPlanItem({
      weekStart: W1,
      name: 'A',
      kind: 'manual',
      source: 'manual',
      servings: 2,
    })
    const b = await createPlanItem({
      weekStart: W2,
      name: 'B',
      kind: 'manual',
      source: 'manual',
      servings: 1,
    })
    await assignSlot({ itemId: a.id, date: MON, meal: 'dinner' })
    await assignSlot({ itemId: b.id, date: new Date('2026-12-01T00:00:00Z'), meal: 'lunch' })

    const weeks = await listPlanWeeks(W1, 2)
    expect(weeks[0].pool[0]).toMatchObject({ name: 'A', servingsUsed: 1 })
    expect(weeks[1].pool[0]).toMatchObject({ name: 'B', servingsUsed: 1 })
  })

  it('defaults to untracked when no count is given', async () => {
    await createPlanItem({ weekStart: W1, name: 'Ragù', kind: 'manual', source: 'manual' })
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool[0].servings).toBeNull()
  })

  it('sets this week\'s servings without touching the recipe', async () => {
    const recipe = await db.recipe.create({
      data: { title: 'Fusilli', servings: 4, instructions: 'x' },
    })
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Fusilli',
      kind: 'recipe',
      source: 'mangia',
      recipeId: recipe.id,
      servings: 4,
    })
    const updated = await setPlanItemServings(item.id, 2)
    expect(updated.servings).toBe(2)
    expect((await db.recipe.findUnique({ where: { id: recipe.id } }))?.servings).toBe(4)
  })

  it('reports what is already planned when servings change', async () => {
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Fusilli',
      kind: 'manual',
      source: 'manual',
      servings: 3,
    })
    await assignSlot({ itemId: item.id, date: MON, meal: 'dinner' })
    // Lowering it below what is planned is allowed: the row reads as over-planned.
    const updated = await setPlanItemServings(item.id, 1)
    expect(updated).toMatchObject({ servings: 1, servingsUsed: 1 })
  })

  it('clears a count back to untracked', async () => {
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Fusilli',
      kind: 'manual',
      source: 'manual',
      servings: 2,
    })
    expect((await setPlanItemServings(item.id, null)).servings).toBeNull()
  })
})

describe('member lanes', () => {
  it('keys slots by lane and returns the member on each entry', async () => {
    const vinny = await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Tacos',
      kind: 'manual',
      source: 'manual',
    })
    await assignSlot({ itemId: item.id, date: MON, meal: 'dinner', memberId: vinny.id })

    const [week] = await listPlanWeeks(W1, 1)
    const entries = week.slots[slotKey(MON, 'dinner', vinny.id)]
    expect(entries).toHaveLength(1)
    expect(entries[0].memberId).toBe(vinny.id)
    // The unassigned lane for that meal is empty.
    expect(week.slots[slotKey(MON, 'dinner')]).toBeUndefined()
  })

  it('keeps each lane in its own key', async () => {
    const vinny = await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    const emily = await db.householdMember.create({ data: { name: 'Emily', sortOrder: 1 } })
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Tacos',
      kind: 'manual',
      source: 'manual',
      servings: 2,
    })
    await assignSlot({ itemId: item.id, date: MON, meal: 'dinner', memberId: vinny.id })
    await assignSlot({ itemId: item.id, date: MON, meal: 'dinner', memberId: emily.id })

    const [week] = await listPlanWeeks(W1, 1)
    expect(week.slots[slotKey(MON, 'dinner', vinny.id)]).toHaveLength(1)
    expect(week.slots[slotKey(MON, 'dinner', emily.id)]).toHaveLength(1)
    expect(week.pool[0].servingsUsed).toBe(2)
  })

  it('puts a slot with no member in the unassigned lane', async () => {
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Tacos',
      kind: 'manual',
      source: 'manual',
    })
    await assignSlot({ itemId: item.id, date: MON, meal: 'dinner' })
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.slots[slotKey(MON, 'dinner', null)]).toHaveLength(1)
    expect(week.slots[slotKey(MON, 'dinner')]).toHaveLength(1)
  })

  it('orders sortOrder within a lane, not across the meal', async () => {
    const vinny = await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    const emily = await db.householdMember.create({ data: { name: 'Emily', sortOrder: 1 } })
    const a = await createPlanItem({
      weekStart: W1,
      name: 'Main',
      kind: 'manual',
      source: 'manual',
    })
    const b = await createPlanItem({
      weekStart: W1,
      name: 'Side',
      kind: 'manual',
      source: 'manual',
    })

    await assignSlot({ itemId: a.id, date: MON, meal: 'dinner', memberId: vinny.id })
    await assignSlot({ itemId: b.id, date: MON, meal: 'dinner', memberId: vinny.id })
    const first = await assignSlot({
      itemId: a.id,
      date: MON,
      meal: 'dinner',
      memberId: emily.id,
    })

    expect(
      week1Lane(await listPlanWeeks(W1, 1), MON, 'dinner', vinny.id).map((e) => e.sortOrder),
    ).toEqual([0, 1])
    // Emily's lane starts again at zero rather than continuing Vinny's count.
    expect(first.sortOrder).toBe(0)
  })

  it('moves a card between lanes and renumbers it in the lane it lands in', async () => {
    const vinny = await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    const emily = await db.householdMember.create({ data: { name: 'Emily', sortOrder: 1 } })
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Tacos',
      kind: 'manual',
      source: 'manual',
    })
    await assignSlot({ itemId: item.id, date: MON, meal: 'dinner', memberId: emily.id })
    const slot = await assignSlot({
      itemId: item.id,
      date: MON,
      meal: 'dinner',
      memberId: vinny.id,
    })

    const moved = await moveSlot(slot.id, { date: MON, meal: 'dinner', memberId: emily.id })
    expect(moved.memberId).toBe(emily.id)
    expect(moved.sortOrder).toBe(1)

    const [week] = await listPlanWeeks(W1, 1)
    expect(week.slots[slotKey(MON, 'dinner', vinny.id)]).toBeUndefined()
    expect(week.slots[slotKey(MON, 'dinner', emily.id)]).toHaveLength(2)
  })

  it('unassigns a card by moving it out of a lane', async () => {
    const vinny = await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Tacos',
      kind: 'manual',
      source: 'manual',
    })
    const slot = await assignSlot({
      itemId: item.id,
      date: MON,
      meal: 'dinner',
      memberId: vinny.id,
    })
    const moved = await moveSlot(slot.id, { date: MON, meal: 'dinner', memberId: null })
    expect(moved.memberId).toBeNull()
  })
})

/** The entries in one lane of one meal, for the assertions above. */
function week1Lane(
  weeks: Awaited<ReturnType<typeof listPlanWeeks>>,
  date: Date,
  meal: string,
  memberId: string | null,
) {
  return weeks[0].slots[slotKey(date, meal, memberId)] ?? []
}

describe('importPlanItems servings', () => {
  it('lands a real bookmarklet export with its recipe servings', async () => {
    // The payload a version-2 bookmarklet produces from a real cart: the
    // whole path, from what the browser copies to what the planner counts.
    const { parseImport } = await import('@/lib/hungryroot/parse')
    const cart = (await import('@/lib/hungryroot/__fixtures__/cart-real.json')).default
    const parsed = parseImport(cart)
    expect(parsed).not.toBeNull()

    await importPlanItems(W1, parsed!.items)
    const [week] = await listPlanWeeks(W1, 1)

    const recipes = week.pool.filter((i) => i.kind === 'recipe')
    expect(recipes).toHaveLength(7)
    expect(recipes.every((r) => r.servings === 2)).toBe(true)

    // And the meals still come through, one serving per package.
    const meals = week.pool.filter((i) => i.kind === 'meal')
    expect(meals).toHaveLength(3)
    expect(meals.every((m) => m.servings === 1)).toBe(true)
  })

  it('gives a packaged meal one serving per unit', async () => {
    await importPlanItems(W1, [{ name: 'Chicken Tikka Masala', quantity: 3, kind: 'meal' }])
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool[0]).toMatchObject({ name: 'Chicken Tikka Masala', servings: 3 })
  })

  it('takes a recipe bundle\'s own serving count', async () => {
    await importPlanItems(W1, [
      { name: 'Vegan Cheese Quesadillas', quantity: 1, kind: 'recipe', servings: 2 },
    ])
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool[0].servings).toBe(2)
  })

  it('leaves a recipe untracked when the payload has no count', async () => {
    // A version-1 bookmarklet export: no servings field at all.
    await importPlanItems(W1, [{ name: 'Creamy Mushroom Fusilli', quantity: 1, kind: 'recipe' }])
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool[0].servings).toBeNull()
  })

  it("keeps a cook's edit when the same recipe is re-imported with a count", async () => {
    await importPlanItems(W1, [
      { name: 'Vegan Cheese Quesadillas', quantity: 1, kind: 'recipe', servings: 2 },
    ])
    const [before] = await listPlanWeeks(W1, 1)
    expect(before.pool[0].servings).toBe(2)

    // The cook says it actually feeds three.
    await setPlanItemServings(before.pool[0].id, 3)
    await importPlanItems(W1, [
      { name: 'Vegan Cheese Quesadillas', quantity: 1, kind: 'recipe', servings: 2 },
    ])
    const [after] = await listPlanWeeks(W1, 1)
    expect(after.pool[0].servings).toBe(3)
  })

  it('never gives a grocery servings', async () => {
    await importPlanItems(W1, [{ name: 'Blueberries', quantity: 2, kind: 'grocery' }])
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool[0].servings).toBeNull()
  })

  it("keeps the cook's edited servings on re-import", async () => {
    await importPlanItems(W1, [{ name: 'Chicken Tikka Masala', quantity: 2, kind: 'meal' }])
    const [before] = await listPlanWeeks(W1, 1)
    await setPlanItemServings(before.pool[0].id, 5)

    // The same line arrives again with its own count: the cook's wins.
    await importPlanItems(W1, [{ name: 'Chicken Tikka Masala', quantity: 2, kind: 'meal' }])
    const [after] = await listPlanWeeks(W1, 1)
    expect(after.pool[0].servings).toBe(5)
  })

  it('fills a gap on re-import when nothing was set', async () => {
    await importPlanItems(W1, [{ name: 'Fusilli', quantity: 1, kind: 'recipe' }])
    const [before] = await listPlanWeeks(W1, 1)
    expect(before.pool[0].servings).toBeNull()

    // Re-imported as a meal, which does carry a count.
    await importPlanItems(W1, [{ name: 'Fusilli', quantity: 2, kind: 'meal' }])
    const [after] = await listPlanWeeks(W1, 1)
    expect(after.pool[0].servings).toBe(2)
  })

  it('does not clear a count when the line arrives untracked', async () => {
    await importPlanItems(W1, [{ name: 'Fusilli', quantity: 2, kind: 'meal' }])
    await importPlanItems(W1, [{ name: 'Fusilli', quantity: 1, kind: 'recipe' }])
    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool[0].servings).toBe(2)
  })
})

describe('fillMeal', () => {
  async function item(servings?: number) {
    return createPlanItem({
      weekStart: W1,
      name: 'Tacos',
      kind: 'manual',
      source: 'manual',
      ...(servings === undefined ? {} : { servings }),
    })
  }

  it('puts the item in every member lane at once', async () => {
    const vinny = await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    const emily = await db.householdMember.create({ data: { name: 'Emily', sortOrder: 1 } })
    const tacos = await item(2)

    const created = await fillMeal({ itemId: tacos.id, date: MON, meal: 'dinner' })
    expect(created).toHaveLength(2)
    expect(created.map((e) => e.memberId).sort()).toEqual([vinny.id, emily.id].sort())

    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool[0].servingsUsed).toBe(2)
  })

  it('fills the single unassigned lane when there is no household', async () => {
    const tacos = await item(1)
    const created = await fillMeal({ itemId: tacos.id, date: MON, meal: 'dinner' })
    expect(created).toHaveLength(1)
    expect(created[0].memberId).toBeNull()
  })

  it('skips the lanes that already have it, so a second tap adds nothing', async () => {
    await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    await db.householdMember.create({ data: { name: 'Emily', sortOrder: 1 } })
    const tacos = await item(2)

    await fillMeal({ itemId: tacos.id, date: MON, meal: 'dinner' })
    const second = await fillMeal({ itemId: tacos.id, date: MON, meal: 'dinner' })
    expect(second).toHaveLength(0)
    expect(await db.planSlot.count()).toBe(2)
  })

  it('tops up a meal that was partly filled by hand', async () => {
    const vinny = await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    await db.householdMember.create({ data: { name: 'Emily', sortOrder: 1 } })
    const tacos = await item(2)
    await assignSlot({ itemId: tacos.id, date: MON, meal: 'dinner', memberId: vinny.id })

    const created = await fillMeal({ itemId: tacos.id, date: MON, meal: 'dinner' })
    expect(created).toHaveLength(1)
    expect(await db.planSlot.count()).toBe(2)
  })

  it('lands under whatever is already in the lane', async () => {
    const vinny = await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    const main = await createPlanItem({
      weekStart: W1,
      name: 'Main',
      kind: 'manual',
      source: 'manual',
    })
    await assignSlot({ itemId: main.id, date: MON, meal: 'dinner', memberId: vinny.id })

    const side = await createPlanItem({
      weekStart: W1,
      name: 'Side',
      kind: 'manual',
      source: 'manual',
    })
    const created = await fillMeal({ itemId: side.id, date: MON, meal: 'dinner' })
    expect(created[0].sortOrder).toBe(1)
  })

  it('touches only the meal it was given', async () => {
    await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    const tacos = await item(3)
    await fillMeal({ itemId: tacos.id, date: MON, meal: 'dinner' })

    const [week] = await listPlanWeeks(W1, 1)
    expect(week.slots[slotKey(MON, 'lunch')]).toBeUndefined()
    expect(week.slots[slotKey(TUE, 'dinner')]).toBeUndefined()
  })

  it('fills past the serving count rather than refusing', async () => {
    await db.householdMember.create({ data: { name: 'Vinny', sortOrder: 0 } })
    await db.householdMember.create({ data: { name: 'Emily', sortOrder: 1 } })
    // One serving, two people: the cook is told by the row going over, not
    // stopped halfway through a fill.
    const tacos = await item(1)
    const created = await fillMeal({ itemId: tacos.id, date: MON, meal: 'dinner' })
    expect(created).toHaveLength(2)

    const [week] = await listPlanWeeks(W1, 1)
    expect(week.pool[0]).toMatchObject({ servings: 1, servingsUsed: 2 })
  })
})

describe('one week’s shop', () => {
  it('ties typed names to recipes by title', async () => {
    const { listWeekRecipes } = await import('./plan')
    const recipe = await db.recipe.create({ data: { title: 'Pork Roast' } })
    const base = { weekStart: W1, source: 'manual' }
    await createPlanItem({ ...base, name: 'pork roast', kind: 'manual' })
    await createPlanItem({ ...base, name: 'Takeaway', kind: 'manual' })
    await createPlanItem({ ...base, name: 'x', kind: 'recipe', recipeId: recipe.id })
    await createPlanItem({ ...base, weekStart: W2, name: 'Pork Roast', kind: 'manual' })
    expect((await listWeekRecipes(TUE)).map(({ name, recipeId }) => [name, recipeId])).toEqual([
      ['pork roast', recipe.id], ['Takeaway', null], ['Pork Roast', recipe.id],
    ])
  })

  it('says which week a recipe is next planned for', async () => {
    const { plannedWeeks } = await import('./plan')
    const [a, b, c] = await Promise.all(
      ['Pork Roast', 'Soup', 'Salad'].map((title) => db.recipe.create({ data: { title } })),
    )
    const base = { source: 'manual', kind: 'manual' }
    await createPlanItem({ ...base, weekStart: W3, name: 'x', recipeId: a.id })
    await createPlanItem({ ...base, weekStart: W2, name: 'pork  roast' })
    await createPlanItem({ ...base, weekStart: W1, name: 'Soup', recipeId: b.id })
    expect([...(await plannedWeeks([a, b, c], new Date('2026-12-02T00:00:00Z')))]).toEqual([[a.id, W2]])
  })

  it('remembers a count for that week alone', async () => {
    const { getWeekTarget, setWeekTarget } = await import('./plan')
    await setWeekTarget(TUE, 5)
    await setWeekTarget(W1, 6)
    expect(await getWeekTarget(W1)).toBe(6)
    expect(await getWeekTarget(W2)).toBeNull()
  })
})

describe('the way from the plan to a recipe', () => {
  const NOW = new Date(2026, 10, 24, 19)

  it('opens a recipe for the servings planned, and finds a typed one by title', async () => {
    const recipe = await db.recipe.create({ data: { title: 'Bean Stew', servings: 4 } })
    const linked = await createPlanItem({
      weekStart: W1, name: 'Bean Stew', kind: 'recipe', source: 'mangia', recipeId: recipe.id, servings: 6,
    })
    await createPlanItem({ weekStart: W1, name: 'bean  stew', kind: 'manual', source: 'manual', servings: 2 })
    await createPlanItem({ weekStart: W1, name: 'Takeout', kind: 'manual', source: 'manual' })
    await assignSlot({ itemId: linked.id, date: TUE, meal: 'dinner' })
    const [week] = await listPlanWeeks(W1, 1)
    expect(Object.fromEntries(week.pool.map((item) => [item.name, item.recipeHref]))).toEqual({
      'Bean Stew': `/recipes/${recipe.id}?servings=6`,
      'bean  stew': `/recipes/${recipe.id}`,
      Takeout: null,
    })
    expect(week.slots[slotKey(TUE, 'dinner')][0].recipeHref).toBe(`/recipes/${recipe.id}?servings=6`)
    await db.recipe.delete({ where: { id: recipe.id } })
  })

  it('says what is for dinner today, and for whom when not everybody', async () => {
    const { plannedTonight } = await import('./plan')
    const [ann, bo] = await Promise.all(
      ['Ann', 'Bo'].map((name, sortOrder) => db.householdMember.create({ data: { name, sortOrder } })),
    )
    const shared = await createPlanItem({ weekStart: W1, name: 'Soup', kind: 'manual', source: 'manual' })
    const own = await createPlanItem({ weekStart: W1, name: 'Fish', kind: 'manual', source: 'manual' })
    await fillMeal({ itemId: shared.id, date: TUE, meal: 'dinner' })
    await assignSlot({ itemId: own.id, date: TUE, meal: 'dinner', memberId: bo.id })
    await assignSlot({ itemId: own.id, date: TUE, meal: 'lunch', memberId: ann.id })
    await assignSlot({ itemId: own.id, date: MON, meal: 'dinner', memberId: ann.id })
    expect(await plannedTonight(NOW)).toEqual([
      { name: 'Soup', recipeHref: null, members: [] },
      { name: 'Fish', recipeHref: null, members: ['Bo'] },
    ])
    await db.householdMember.deleteMany()
  })
})
