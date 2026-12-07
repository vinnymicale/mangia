import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'
import type * as HouseholdModule from './household'
import type * as PlanModule from './plan'
import type { db as Db } from './client'

let cleanup: () => void
let db: typeof Db
let listMembers: typeof HouseholdModule.listMembers
let createMember: typeof HouseholdModule.createMember
let updateMember: typeof HouseholdModule.updateMember
let deleteMember: typeof HouseholdModule.deleteMember
let moveMember: typeof HouseholdModule.moveMember
let reorderMembers: typeof HouseholdModule.reorderMembers
let paletteSlot: typeof HouseholdModule.paletteSlot
let createPlanItem: typeof PlanModule.createPlanItem
let assignSlot: typeof PlanModule.assignSlot

const W1 = new Date('2026-11-23T00:00:00Z')
const MON = W1

beforeAll(() => {
  const testDb = createTestDatabase()
  process.env.DATABASE_URL = testDb.url
  cleanup = testDb.cleanup
})

beforeAll(async () => {
  ;({
    listMembers,
    createMember,
    updateMember,
    deleteMember,
    moveMember,
    reorderMembers,
    paletteSlot,
  } = await import('./household'))
  ;({ createPlanItem, assignSlot } = await import('./plan'))
  ;({ db } = await import('./client'))
})

beforeEach(async () => {
  await db.planSlot.deleteMany()
  await db.planItem.deleteMany()
  await db.householdMember.deleteMany()
})

afterAll(() => cleanup())

describe('household members', () => {
  it('appends each new member to the end of the lane order', async () => {
    await createMember('Vinny')
    await createMember('Emily')
    const members = await listMembers()
    expect(members.map((m) => m.name)).toEqual(['Vinny', 'Emily'])
    expect(members.map((m) => m.sortOrder)).toEqual([0, 1])
  })

  it('starts everyone at no planned meals', async () => {
    await createMember('Vinny')
    expect((await listMembers())[0].slotCount).toBe(0)
  })

  it('counts each member only their own planned meals', async () => {
    const vinny = await createMember('Vinny')
    const emily = await createMember('Emily')
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Tacos',
      kind: 'manual',
      source: 'manual',
    })
    await assignSlot({ itemId: item.id, date: MON, meal: 'dinner', memberId: vinny.id })
    await assignSlot({ itemId: item.id, date: MON, meal: 'lunch', memberId: vinny.id })
    await assignSlot({ itemId: item.id, date: MON, meal: 'dinner', memberId: emily.id })
    // An unassigned slot belongs to nobody and is nobody's count.
    await assignSlot({ itemId: item.id, date: MON, meal: 'breakfast' })

    const counts = Object.fromEntries((await listMembers()).map((m) => [m.name, m.slotCount]))
    expect(counts).toEqual({ Vinny: 2, Emily: 1 })
  })

  it('renames a member', async () => {
    const member = await createMember('Vinny')
    await updateMember(member.id, { name: 'Vincent' })
    expect((await listMembers())[0].name).toBe('Vincent')
  })

  it('ignores an empty patch', async () => {
    const member = await createMember('Vinny')
    await updateMember(member.id, {})
    expect((await listMembers())[0].name).toBe('Vinny')
  })

  it('deletes a member and cascades only their slots', async () => {
    const vinny = await createMember('Vinny')
    const emily = await createMember('Emily')
    const item = await createPlanItem({
      weekStart: W1,
      name: 'Tacos',
      kind: 'manual',
      source: 'manual',
    })
    await assignSlot({ itemId: item.id, date: MON, meal: 'dinner', memberId: vinny.id })
    await assignSlot({ itemId: item.id, date: MON, meal: 'dinner', memberId: emily.id })
    await assignSlot({ itemId: item.id, date: MON, meal: 'breakfast' })

    await deleteMember(vinny.id)

    const left = await db.planSlot.findMany({ orderBy: { meal: 'asc' } })
    expect(left.map((s) => s.memberId)).toEqual([null, emily.id])
    // The item itself survives: removing a person frees servings, it does not
    // take the food off the list.
    expect(await db.planItem.count()).toBe(1)
  })
})

describe('lane order', () => {
  it('swaps a member with the one above it', async () => {
    await createMember('Vinny')
    const emily = await createMember('Emily')
    await moveMember(emily.id, 'up')
    expect((await listMembers()).map((m) => m.name)).toEqual(['Emily', 'Vinny'])
  })

  it('swaps a member with the one below it', async () => {
    await createMember('Vinny')
    const emily = await createMember('Emily')
    await createMember('Nonna')
    await moveMember(emily.id, 'down')
    expect((await listMembers()).map((m) => m.name)).toEqual(['Vinny', 'Nonna', 'Emily'])
  })

  it('does nothing at either end', async () => {
    const vinny = await createMember('Vinny')
    const emily = await createMember('Emily')
    await moveMember(vinny.id, 'up')
    await moveMember(emily.id, 'down')
    expect((await listMembers()).map((m) => m.name)).toEqual(['Vinny', 'Emily'])
  })

  it('reorders rows that share a sortOrder instead of silently doing nothing', async () => {
    await createMember('A')
    const b = await createMember('B')
    await db.householdMember.updateMany({ data: { sortOrder: 0 } })
    await moveMember(b.id, 'up')
    expect((await listMembers()).map((m) => m.name)).toEqual(['B', 'A'])
  })
})

describe('reorderMembers', () => {
  async function names() {
    return (await listMembers()).map((m) => m.name)
  }

  it('moves a member down the list, sliding the others up', async () => {
    const a = await createMember('A')
    await createMember('B')
    await createMember('C')
    await reorderMembers(a.id, 2)
    expect(await names()).toEqual(['B', 'C', 'A'])
  })

  it('moves a member up the list', async () => {
    await createMember('A')
    await createMember('B')
    const c = await createMember('C')
    await reorderMembers(c.id, 0)
    expect(await names()).toEqual(['C', 'A', 'B'])
  })

  it('leaves the order alone when dropped where it already is', async () => {
    await createMember('A')
    const b = await createMember('B')
    await createMember('C')
    await reorderMembers(b.id, 1)
    expect(await names()).toEqual(['A', 'B', 'C'])
  })

  it('clamps a drop past the end to last', async () => {
    const a = await createMember('A')
    await createMember('B')
    await reorderMembers(a.id, 99)
    expect(await names()).toEqual(['B', 'A'])
  })

  it('renumbers sortOrder contiguously, so colours stay distinct', async () => {
    const a = await createMember('A')
    await createMember('B')
    await createMember('C')
    await reorderMembers(a.id, 2)
    expect((await listMembers()).map((m) => m.sortOrder)).toEqual([0, 1, 2])
  })

  it('ignores a member that is not there', async () => {
    await createMember('A')
    await reorderMembers('nope', 0)
    expect(await names()).toEqual(['A'])
  })
})

describe('paletteSlot', () => {
  it('cycles through the palette', () => {
    expect([0, 1, 2, 3, 4].map(paletteSlot)).toEqual([0, 1, 2, 0, 1])
  })

  it('keeps a negative order inside the palette', () => {
    expect(paletteSlot(-1)).toBe(2)
  })
})
