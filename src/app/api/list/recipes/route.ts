import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addRecipeToList, removeRecipeFromList } from '@/lib/db/shoppingList'

const BodySchema = z.object({ recipeId: z.string().min(1) })

/** Puts a recipe's ingredients on the shopping list. */
export async function POST(request: Request) {
  const parsed = BodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Expected a "recipeId".' }, { status: 400 })
  }
  const result = await addRecipeToList(parsed.data.recipeId)
  if (result === null) return NextResponse.json({ error: 'No such recipe.' }, { status: 404 })
  return NextResponse.json({ result })
}

/** Takes what a recipe wanted, and is not bought yet, back off. */
export async function DELETE(request: Request) {
  const parsed = BodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Expected a "recipeId".' }, { status: 400 })
  }
  await removeRecipeFromList(parsed.data.recipeId)
  return NextResponse.json({ ok: true })
}
