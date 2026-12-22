import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addRecipeToList } from '@/lib/db/shoppingList'

const BodySchema = z.object({ recipeId: z.string().min(1) })

/** Adds a recipe's ingredients to a list. `added` is false if it was there already. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const parsed = BodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Expected a "recipeId".' }, { status: 400 })
  }
  const result = await addRecipeToList((await params).id, parsed.data.recipeId, new Date())
  if (result === null) {
    return NextResponse.json({ error: 'No such list or recipe.' }, { status: 404 })
  }
  return NextResponse.json(result)
}
