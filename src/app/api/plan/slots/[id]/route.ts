import { NextResponse } from 'next/server'
import { z } from 'zod'
import { moveSlot, deleteSlot } from '@/lib/db/plan'
import { MEALS } from '@/app/plan/window'

const moveSchema = z.object({
  date: z.string().refine((s) => !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()), {
    message: 'date must be YYYY-MM-DD',
  }),
  meal: z.enum(MEALS),
})

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  let json: unknown
  try {
    json = await request.json()
  } catch {
    return NextResponse.json({ error: 'That is not JSON.' }, { status: 400 })
  }

  const parsed = moveSchema.safeParse(json)
  if (!parsed.success) {
    return NextResponse.json({ error: 'That is not a valid meal slot.' }, { status: 400 })
  }

  const { date, meal } = parsed.data
  try {
    const entry = await moveSlot(id, { date: new Date(`${date}T00:00:00Z`), meal })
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
