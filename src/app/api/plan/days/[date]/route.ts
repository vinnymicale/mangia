import { NextResponse } from 'next/server'
import { clearDay } from '@/lib/db/plan'

export async function DELETE(_request: Request, { params }: { params: Promise<{ date: string }> }) {
  const { date } = await params
  const day = new Date(`${date}T00:00:00Z`)
  if (Number.isNaN(day.getTime())) {
    return NextResponse.json({ error: 'That is not a date.' }, { status: 400 })
  }

  // A day with nothing planned clears to zero rather than 404ing.
  const cleared = await clearDay(day)
  return NextResponse.json({ cleared })
}
