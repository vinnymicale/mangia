import { NextResponse } from 'next/server'
import { z } from 'zod'
import { PickError, swapPick } from '@/lib/db/weekPicks'

const bodySchema = z.object({ recipeId: z.string().min(1) })

/** Puts another recipe in this pick's place. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose a recipe.' }, { status: 400 })
  try {
    await swapPick((await params).id, parsed.data.recipeId)
  } catch (error) {
    if (!(error instanceof PickError)) throw error
    return NextResponse.json({ error: error.message }, { status: 409 })
  }
  return NextResponse.json({ ok: true })
}
