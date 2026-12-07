import { NextResponse } from 'next/server'
import { z } from 'zod'
import { fillMeal } from '@/lib/db/plan'
import { db } from '@/lib/db/client'
import { MEALS } from '@/app/plan/window'

/**
 * "Everyone has the tacos": one item into every lane of one meal.
 *
 * Its own route rather than a flag on POST /slots, because it creates N rows
 * and returns N entries -- a different shape of answer, and one the client
 * must not have to assemble from N requests that can half-fail.
 */
const bodySchema = z.object({
  itemId: z.string().min(1),
  date: z.string().refine((s) => !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()), {
    message: 'date must be YYYY-MM-DD',
  }),
  meal: z.enum(MEALS),
})

export async function POST(request: Request) {
  let json: unknown
  try {
    json = await request.json()
  } catch {
    return NextResponse.json({ error: 'That is not JSON.' }, { status: 400 })
  }

  const parsed = bodySchema.safeParse(json)
  if (!parsed.success) {
    return NextResponse.json({ error: 'That is not a valid meal slot.' }, { status: 400 })
  }

  const { itemId, date, meal } = parsed.data

  // Checked up front: the transaction below would fail on the foreign key
  // anyway, but then the message could not say which thing went missing.
  const item = await db.planItem.findUnique({ where: { id: itemId }, select: { id: true } })
  if (item === null) {
    return NextResponse.json({ error: 'That item is no longer in the list.' }, { status: 400 })
  }

  const entries = await fillMeal({ itemId, date: new Date(`${date}T00:00:00Z`), meal })
  return NextResponse.json({ entries, filled: entries.length }, { status: 201 })
}
