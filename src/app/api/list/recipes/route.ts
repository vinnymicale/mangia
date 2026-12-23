import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addRecipeToList, removeRecipeFromList, setRecipeTimes } from '@/lib/db/shoppingList'
import { MAX_TIMES } from '@/lib/scale'

const BodySchema = z.object({ recipeId: z.string().min(1) })

/** A fraction when the recipe is made for other than it is written for. */
const TimesSchema = z.number().min(0.01).max(MAX_TIMES)
const PostSchema = BodySchema.extend({ times: TimesSchema.default(1) })
const PatchSchema = BodySchema.extend({ times: TimesSchema })

/** Puts a recipe's ingredients on the shopping list. */
export async function POST(request: Request) {
  const parsed = PostSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Expected a "recipeId".' }, { status: 400 })
  }
  const result = await addRecipeToList(parsed.data.recipeId, parsed.data.times)
  if (result === null) return NextResponse.json({ error: 'No such recipe.' }, { status: 404 })
  return NextResponse.json({ result })
}

/** Sets how many times over a recipe on the list is wanted. */
export async function PATCH(request: Request) {
  const parsed = PatchSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: `Expected a "recipeId" and "times" up to ${MAX_TIMES}.` },
      { status: 400 },
    )
  }
  return NextResponse.json({ times: await setRecipeTimes(parsed.data.recipeId, parsed.data.times) })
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
