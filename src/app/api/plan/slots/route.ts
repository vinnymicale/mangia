import { NextResponse } from 'next/server'
import { z } from 'zod'
import { assignSlot, clearWindow } from '@/lib/db/plan'
import { MEALS } from '@/app/plan/window'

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
  try {
    const entry = await assignSlot({ itemId, date: new Date(`${date}T00:00:00Z`), meal })
    return NextResponse.json(entry, { status: 201 })
  } catch {
    // The only way this fails is a foreign key: the item is gone.
    return NextResponse.json({ error: 'That item is no longer in the list.' }, { status: 400 })
  }
}

/** Clears every planned day in the window the page is showing. */
export async function DELETE(request: Request) {
  const url = new URL(request.url)
  const from = url.searchParams.get('from') ?? ''
  const weeks = Number(url.searchParams.get('weeks'))
  const date = new Date(`${from}T00:00:00Z`)

  if (Number.isNaN(date.getTime()) || !Number.isInteger(weeks) || weeks < 1) {
    return NextResponse.json({ error: 'That is not a valid window.' }, { status: 400 })
  }

  // Clearing a window that holds nothing succeeds and reports zero.
  const cleared = await clearWindow(date, weeks)
  return NextResponse.json({ cleared })
}
