import { NextResponse } from 'next/server'
import { z } from 'zod'
import { assignSlot, clearWindow } from '@/lib/db/plan'
import { quickAddItem } from '@/lib/db/quickAdds'
import { db } from '@/lib/db/client'
import { MEALS } from '@/app/plan/window'

const bodySchema = z.object({
  // One or the other: a quick add belongs to no week until it is placed.
  itemId: z.string().min(1).optional(),
  quickAddId: z.string().min(1).optional(),
  date: z.string().refine((s) => !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()), {
    message: 'date must be YYYY-MM-DD',
  }),
  meal: z.enum(MEALS),
  // Optional and nullable: a board with no household sends nothing and the
  // slot belongs to nobody, which is what it did before lanes existed.
  memberId: z.string().min(1).nullable().optional(),
}).refine((body) => (body.itemId === undefined) !== (body.quickAddId === undefined))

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

  const { quickAddId, date, meal, memberId } = parsed.data

  // Checked before the insert rather than read off the foreign-key failure:
  // the item and the member both sit behind one, and the cook needs to know
  // which of the two went missing.
  if (memberId != null) {
    const member = await db.householdMember.findUnique({
      where: { id: memberId },
      select: { id: true },
    })
    if (member === null) {
      return NextResponse.json({ error: 'That person is no longer here.' }, { status: 400 })
    }
  }

  const itemId = quickAddId
    ? await quickAddItem(quickAddId, new Date(`${date}T00:00:00Z`))
    : parsed.data.itemId
  if (!itemId) {
    return NextResponse.json({ error: 'That quick add is no longer here.' }, { status: 400 })
  }

  try {
    const entry = await assignSlot({
      itemId,
      date: new Date(`${date}T00:00:00Z`),
      meal,
      memberId: memberId ?? null,
    })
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
