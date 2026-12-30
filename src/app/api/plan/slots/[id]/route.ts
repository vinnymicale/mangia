import { NextResponse } from 'next/server'
import { z } from 'zod'
import { moveSlot, deleteSlot, setSlotServings } from '@/lib/db/plan'
import { db } from '@/lib/db/client'
import { MEALS } from '@/app/plan/window'

const moveSchema = z.object({
  date: z.string().refine((s) => !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()), {
    message: 'date must be YYYY-MM-DD',
  }),
  meal: z.enum(MEALS),
  /** Which lane it lands in. Null drops it into the unassigned lane. */
  memberId: z.string().min(1).nullable().optional(),
})

/** How much of it one person has, in quarters. */
const portionSchema = z.strictObject({ servings: z.number().min(0.25).max(4).multipleOf(0.25) })

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  let json: unknown
  try {
    json = await request.json()
  } catch {
    return NextResponse.json({ error: 'That is not JSON.' }, { status: 400 })
  }

  const portion = portionSchema.safeParse(json)
  if (portion.success) {
    const entry = await setSlotServings(id, portion.data.servings)
    return entry === null
      ? NextResponse.json({ error: 'That slot is no longer there.' }, { status: 404 })
      : NextResponse.json(entry)
  }

  const parsed = moveSchema.safeParse(json)
  if (!parsed.success) {
    return NextResponse.json({ error: 'That is not a valid meal slot.' }, { status: 400 })
  }

  const { date, meal, memberId } = parsed.data

  if (memberId != null) {
    const member = await db.householdMember.findUnique({
      where: { id: memberId },
      select: { id: true },
    })
    if (member === null) {
      return NextResponse.json({ error: 'That person is no longer here.' }, { status: 400 })
    }
  }

  try {
    const entry = await moveSlot(id, {
      date: new Date(`${date}T00:00:00Z`),
      meal,
      memberId: memberId ?? null,
    })
    return NextResponse.json(entry)
  } catch {
    return NextResponse.json({ error: 'That slot is no longer there.' }, { status: 404 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await deleteSlot(id)
  return NextResponse.json({ ok: true })
}
