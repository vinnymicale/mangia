import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createPlanItem } from '@/lib/db/plan'
import { startOfWeek } from '@/lib/plan/dates'

// Closed sets, validated at the boundary: a typo must not land in the database
// as a kind nothing renders.
const bodySchema = z.object({
  weekStart: z.string().refine((s) => !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()), {
    message: 'weekStart must be YYYY-MM-DD',
  }),
  name: z.string().trim().min(1),
  kind: z.enum(['recipe', 'meal', 'grocery', 'manual']),
  source: z.enum(['mangia', 'hungryroot', 'manual']),
  recipeId: z.string().nullable().optional(),
  quantity: z.number().int().positive().nullable().optional(),
  // Null is a real value here, not an omission: it means "not tracked", so
  // the row never greys out.
  servings: z.number().int().positive().nullable().optional(),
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
    return NextResponse.json({ error: 'That is not a valid plan item.' }, { status: 400 })
  }

  const { weekStart, ...rest } = parsed.data
  const item = await createPlanItem({
    ...rest,
    weekStart: startOfWeek(new Date(`${weekStart}T00:00:00Z`)),
  })
  return NextResponse.json(item, { status: 201 })
}
