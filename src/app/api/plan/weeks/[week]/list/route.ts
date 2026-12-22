import { NextResponse } from 'next/server'
import { syncWeekList } from '@/lib/db/shoppingList'
import { parseIsoDay } from '@/lib/plan/dates'

/**
 * Makes the week's list, or updates the one it has. Everything it needs is on
 * the plan already, so there is no body.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ week: string }> }) {
  const week = parseIsoDay((await params).week)
  if (week === null) {
    return NextResponse.json({ error: 'The week must be YYYY-MM-DD.' }, { status: 400 })
  }
  const id = await syncWeekList(week, new Date())
  if (id === null) {
    return NextResponse.json({ error: 'This week has no recipes to shop for.' }, { status: 422 })
  }
  return NextResponse.json({ id })
}
