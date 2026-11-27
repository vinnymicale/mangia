import { NextResponse } from 'next/server'
import { z } from 'zod'
import { parseImport } from '@/lib/hungryroot/parse'
import { importPlanItems } from '@/lib/db/plan'
import { startOfWeek } from '@/lib/plan/dates'

const bodySchema = z.object({
  // A date string, not a Date: this crosses JSON.
  weekStart: z.string().refine((s) => !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()), {
    message: 'weekStart must be YYYY-MM-DD',
  }),
  // Either shape: the bookmarklet's payload or a raw cart response.
  payload: z.unknown(),
  // Absent means preview: the pool is only written when the cook says so.
  commit: z.boolean().optional(),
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
    return NextResponse.json(
      { error: "That doesn't look like a Hungryroot export." },
      { status: 400 },
    )
  }

  const { weekStart, payload, commit } = parsed.data
  const week = startOfWeek(new Date(`${weekStart}T00:00:00Z`))

  const imported = parseImport(payload)
  if (imported === null) {
    return NextResponse.json(
      { error: "That doesn't look like a Hungryroot export." },
      { status: 400 },
    )
  }

  if (!commit) {
    const counts = { recipe: 0, meal: 0, grocery: 0 } as Record<string, number>
    for (const item of imported.items) counts[item.kind] = (counts[item.kind] ?? 0) + 1
    return NextResponse.json({ route: imported.route, items: imported.items, counts })
  }

  const result = await importPlanItems(week, imported.items)
  return NextResponse.json(result)
}
