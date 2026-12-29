import { NextResponse } from 'next/server'
import { z } from 'zod'
import { generateWeek } from '@/lib/db/suggest'
import { parseIsoDay } from '@/lib/plan/dates'

const bodySchema = z.object({ mode: z.enum(['fill', 'replace']) })

/** Chooses recipes for the places this week has left, or starts it over. */
export async function POST(request: Request, { params }: { params: Promise<{ week: string }> }) {
  const week = parseIsoDay((await params).week)
  if (week === null) {
    return NextResponse.json({ error: 'The week must be YYYY-MM-DD.' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Say whether to fill the week or replace it.' }, { status: 400 })
  }
  return NextResponse.json(await generateWeek(week, new Date(), parsed.data.mode))
}
