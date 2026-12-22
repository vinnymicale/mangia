import { NextResponse } from 'next/server'
import { addWeekToList } from '@/lib/db/shoppingList'
import { parseIsoDay } from '@/lib/plan/dates'

/**
 * Puts the week's recipes on the shopping list. Everything it needs is on the
 * plan already, so there is no body.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ week: string }> }) {
  const week = parseIsoDay((await params).week)
  if (week === null) {
    return NextResponse.json({ error: 'The week must be YYYY-MM-DD.' }, { status: 400 })
  }
  return NextResponse.json({ added: await addWeekToList(week, new Date()) })
}
