import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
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
  } = await import('./plan'))
  ;({ db } = await import('./client'))
})

beforeEach(async () => {
  await db.planSlot.deleteMany()
  await db.planItem.deleteMany()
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
    expect(week.slots['2026-11-23:dinner'].map((s) => s.name)).toEqual(['Main', 'Side'])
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
    expect(week.slots['2026-11-23:lunch']).toHaveLength(1)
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
    expect(week.slots['2026-11-23:dinner']).toBeUndefined()
    expect(week.slots['2026-11-24:breakfast'].map((s) => s.name)).toEqual(['Ragù'])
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
    expect(week.slots['2026-11-23:dinner']).toBeUndefined()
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
    expect(week.slots['2026-11-23:dinner']).toBeUndefined()
    expect(week.slots['2026-11-24:dinner']).toHaveLength(1)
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
