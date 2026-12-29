import { NextResponse } from 'next/server'
import { z } from 'zod'
import { copyWeek } from '@/lib/db/planHistory'
import { parseIsoDay } from '@/lib/plan/dates'

const bodySchema = z.object({
  to: z.string(),
  itemIds: z.array(z.string().min(1)).min(1),
  /** Also put them on the same weekdays, for the same people. */
  days: z.boolean(),
})

/** Copies entries of this week into another one. */
export async function POST(request: Request, { params }: { params: Promise<{ week: string }> }) {
  const from = parseIsoDay((await params).week)
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  const to = parsed.success ? parseIsoDay(parsed.data.to) : null
  if (from === null || !parsed.success || to === null) {
    return NextResponse.json({ error: 'Choose a week and at least one recipe.' }, { status: 400 })
  }
  const { itemIds, days } = parsed.data
  return NextResponse.json(await copyWeek({ from, to, itemIds, days }))
}
