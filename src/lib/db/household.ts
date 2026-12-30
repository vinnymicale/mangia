import { db } from './client'
import type { Macros } from '@/lib/plan/macros'
import { PALETTE_SLOTS, paletteSlot, type Member } from './household-shared'

// Re-exported so server callers keep importing them from one place.
export { PALETTE_SLOTS, paletteSlot }
export type { Member }

type GoalColumns = {
  goalKcal: number | null
  goalProtein: number | null
  goalCarbs: number | null
  goalFat: number | null
  goalFiber: number | null
}

const toGoals = (row: GoalColumns): Macros => ({
  kcal: row.goalKcal,
  protein: row.goalProtein,
  carbs: row.goalCarbs,
  fat: row.goalFat,
  fiber: row.goalFiber,
})

/** Replaces all of one person's goals: a null clears that one. */
export async function setMemberGoals(id: string, goals: Macros): Promise<void> {
  await db.householdMember.update({
    where: { id },
    data: {
      goalKcal: goals.kcal,
      goalProtein: goals.protein,
      goalCarbs: goals.carbs,
      goalFat: goals.fat,
      goalFiber: goals.fiber,
    },
  })
}

/**
 * Every member with the count of meals they have planned, in lane order.
 * One grouped count, not one query per member: the Settings panel needs the
 * count on every row to name the consequence of Remove.
 */
export async function listMembers(): Promise<Member[]> {
  const [rows, counts] = await Promise.all([
    db.householdMember.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    }),
    db.planSlot.groupBy({
      by: ['memberId'],
      _count: { _all: true },
    }),
  ])

  const byMember = new Map(
    counts
      .filter((c): c is typeof c & { memberId: string } => c.memberId !== null)
      .map((c) => [c.memberId, c._count._all]),
  )

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    sortOrder: row.sortOrder,
    slotCount: byMember.get(row.id) ?? 0,
    goals: toGoals(row),
    color: row.color,
  }))
}

/** Appends a member to the end of the lane order. */
export async function createMember(name: string): Promise<Member> {
  const last = await db.householdMember.findFirst({
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true },
  })
  const row = await db.householdMember.create({
    data: { name, sortOrder: (last?.sortOrder ?? -1) + 1 },
  })
  return { id: row.id, name: row.name, sortOrder: row.sortOrder, slotCount: 0, goals: toGoals(row), color: row.color }
}

/**
 * Renames or reorders one member. A blank name is the caller's to reject --
 * the route reverts to the old one rather than storing an unnamed lane.
 */
export async function updateMember(
  id: string,
  patch: { name?: string; sortOrder?: number; color?: string | null },
): Promise<void> {
  const data: typeof patch = {}
  if (patch.name !== undefined) data.name = patch.name
  if (patch.sortOrder !== undefined) data.sortOrder = patch.sortOrder
  if (patch.color !== undefined) data.color = patch.color
  if (Object.keys(data).length === 0) return
  await db.householdMember.update({ where: { id }, data })
}

/** Removes a member. Their planned slots go with them, by cascade. */
export async function deleteMember(id: string): Promise<void> {
  await db.householdMember.delete({ where: { id } })
}

/**
 * Moves one member to `toIndex` in the lane order, sliding everyone between
 * along by one.
 *
 * Drag-and-drop is not a swap: dropping the last person onto the first has to
 * renumber every row in between, not trade two of them. One transaction
 * writing the whole order, so a half-applied drag cannot leave two people on
 * one sortOrder and the colours duplicated.
 */
export async function reorderMembers(id: string, toIndex: number): Promise<void> {
  const members = await db.householdMember.findMany({
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { id: true },
  })
  const from = members.findIndex((m) => m.id === id)
  if (from === -1) return

  // Clamped rather than rejected: a drop past the end of the list means "last",
  // which is what the cook did, not an error to refuse.
  const to = Math.min(Math.max(toIndex, 0), members.length - 1)
  if (to === from) return

  const order = members.map((m) => m.id)
  const [moved] = order.splice(from, 1)
  order.splice(to, 0, moved)

  await db.$transaction(
    order.map((memberId, index) =>
      db.householdMember.update({ where: { id: memberId }, data: { sortOrder: index } }),
    ),
  )
}

/**
 * Swaps a member with its neighbour in `direction`. The keyboard path for
 * reordering, so it is a single call rather than two PATCHes the UI has to
 * sequence: a half-applied swap would put two members on one sortOrder.
 */
export async function moveMember(
  id: string,
  direction: 'up' | 'down',
): Promise<void> {
  const members = await db.householdMember.findMany({
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, sortOrder: true },
  })
  const index = members.findIndex((m) => m.id === id)
  if (index === -1) return
  const target = direction === 'up' ? index - 1 : index + 1
  // Already at the end it is being moved towards: nothing to do.
  if (target < 0 || target >= members.length) return

  const a = members[index]
  const b = members[target]
  // Positions, not stored values: rows that share a sortOrder (or were
  // seeded out of order) would otherwise swap to no visible effect.
  await db.$transaction([
    db.householdMember.update({ where: { id: a.id }, data: { sortOrder: target } }),
    db.householdMember.update({ where: { id: b.id }, data: { sortOrder: index } }),
  ])
}
