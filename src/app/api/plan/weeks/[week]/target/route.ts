import { NextResponse } from 'next/server'
import { z } from 'zod'
import { MAX_RECIPES_PER_WEEK } from '@/lib/config-shared'
import { setWeekTarget } from '@/lib/db/plan'
import { parseIsoDay } from '@/lib/plan/dates'

const bodySchema = z.object({ recipes: z.number().int().min(1).max(MAX_RECIPES_PER_WEEK) })

/** How many recipes this week is for. The saved default is left alone. */
export async function PUT(request: Request, { params }: { params: Promise<{ week: string }> }) {
  const week = parseIsoDay((await params).week)
  if (week === null) {
    return NextResponse.json({ error: 'The week must be YYYY-MM-DD.' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'That is not a usable count.' }, { status: 400 })
  }
  await setWeekTarget(week, parsed.data.recipes)
  return NextResponse.json({ ok: true })
}
