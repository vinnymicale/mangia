import { NextResponse } from 'next/server'
import { z } from 'zod'
import { deleteMember, moveMember, reorderMembers, setMemberGoals, updateMember } from '@/lib/db/household'

const MAX_NAME = 40

// Above zero: a goal of nothing is no goal, which is what null says.
const goal = z.number().finite().positive().max(20_000).nullable()
const goalsSchema = z.object({ kcal: goal, protein: goal, carbs: goal, fat: goal, fiber: goal })

/**
 * A rename, or a reorder by one of two routes.
 *
 * `move` is the up/down buttons: a swap with a neighbour. `toIndex` is a drag:
 * a move to an arbitrary position, sliding everyone between along. Both are
 * verbs rather than a bare sortOrder, because each has to be atomic and a
 * client sending raw sort orders one at a time cannot make it so.
 */
const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_NAME).optional(),
    move: z.enum(['up', 'down']).optional(),
    toIndex: z.number().int().min(0).optional(),
    goals: goalsSchema.optional(),
    // Null goes back to the color their place gives them.
    color: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional(),
  })
  .refine(
    (body) => Object.values(body).some((value) => value !== undefined),
    'nothing to change',
  )

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  let json: unknown
  try {
    json = await request.json()
  } catch {
    return NextResponse.json({ error: 'That is not JSON.' }, { status: 400 })
  }

  const parsed = patchSchema.safeParse(json)
  if (!parsed.success) {
    // A blank name lands here, and the panel reverts to the old one rather
    // than leaving a lane with nothing to label it.
    return NextResponse.json({ error: 'That is not a usable change.' }, { status: 400 })
  }

  const { name, move, toIndex, goals, color } = parsed.data
  try {
    if (move !== undefined) await moveMember(id, move)
    if (toIndex !== undefined) await reorderMembers(id, toIndex)
    if (goals !== undefined) await setMemberGoals(id, goals)
    if (name !== undefined || color !== undefined) await updateMember(id, { name, color })
  } catch {
    return NextResponse.json({ error: 'That person is no longer here.' }, { status: 404 })
  }
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    await deleteMember(id)
  } catch {
    // Already gone is the outcome the caller wanted.
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ ok: true })
}
