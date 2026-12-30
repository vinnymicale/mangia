import { NextResponse } from 'next/server'
import { z } from 'zod'
import { saveUsualMeals } from '@/lib/db/preplan'
import { generateWeek } from '@/lib/db/suggest'
import { MEALS } from '@/app/plan/window'
import { parseIsoDay } from '@/lib/plan/dates'
import { COOKED } from '@/lib/plan/meals'

const id = z.string().min(1)
const cell = z.object({ day: z.number().int().min(0).max(6), meal: z.enum(COOKED) })
const bodySchema = z.object({
  mode: z.enum(['fill', 'replace']),
  /** What is decided about the week already. */
  preplan: z
    .object({
      rows: z
        .array(
          z.object({
            itemId: id.nullable(),
            quickAddId: id.nullable(),
            recipeId: id.nullable(),
            name: z.string().trim().min(1).max(200),
            meal: z.enum(MEALS),
            cells: z.record(z.string(), z.array(z.number().int().min(0).max(6)).max(7)),
          }),
        )
        .max(50),
      removed: z.array(z.object({ itemId: id, meal: z.enum(MEALS) })).max(50),
    })
    .optional(),
  /** The meals to have a recipe for. */
  meals: z.array(cell).max(21).optional(),
  /** Fewer than there are meals leaves the rest to leftovers. */
  recipes: z.number().int().min(0).max(21).optional(),
  /** Those the next week is to start from, taken ones included. */
  usual: z.array(cell).max(21).optional(),
})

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
  const { mode, preplan, meals, recipes, usual } = parsed.data
  const now = new Date()
  const result = await generateWeek(week, now, mode, { preplan, meals, recipes })
  if (usual) await saveUsualMeals(usual, week, now)
  return NextResponse.json(result)
}
