import { NextResponse } from 'next/server'
import { z } from 'zod'
import { setWeekInfo } from '@/lib/db/planHistory'
import { parseIsoDay } from '@/lib/plan/dates'

const bodySchema = z
  .object({ favorite: z.boolean().optional(), name: z.string().max(80).nullable().optional() })
  .refine((body) => body.favorite !== undefined || body.name !== undefined)

/** Marks a week as a favorite, or names it. What is left out stays as it was. */
export async function PATCH(request: Request, { params }: { params: Promise<{ week: string }> }) {
  const week = parseIsoDay((await params).week)
  if (week === null) {
    return NextResponse.json({ error: 'The week must be YYYY-MM-DD.' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Give a favorite or a name.' }, { status: 400 })
  }
  await setWeekInfo(week, parsed.data)
  return NextResponse.json({ ok: true })
}
