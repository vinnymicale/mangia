import { NextResponse } from 'next/server'
import { z } from 'zod'
import { planListRecipes } from '@/lib/db/shoppingList'
import { parseIsoDay } from '@/lib/plan/dates'

const bodySchema = z.object({ recipeIds: z.array(z.string().min(1)).min(1) })

/** Puts recipes from the shopping list in the week's pool. */
export async function POST(request: Request, { params }: { params: Promise<{ week: string }> }) {
  const week = parseIsoDay((await params).week)
  if (week === null) {
    return NextResponse.json({ error: 'The week must be YYYY-MM-DD.' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Choose at least one recipe.' }, { status: 400 })
  }
  return NextResponse.json({ added: await planListRecipes(week, parsed.data.recipeIds, new Date()) })
}
