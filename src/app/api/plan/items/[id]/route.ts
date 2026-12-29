import { NextResponse } from 'next/server'
import { z } from 'zod'
import { setPlanItemServings } from '@/lib/db/plan'
import { removePick } from '@/lib/db/weekPicks'

/**
 * Servings only. The rest of a pooled item is set when it is added and never
 * edited: a name typed wrong is removed and re-added, which is one tap.
 *
 * Null is a value, not an omission -- it clears the count back to untracked --
 * so the key has to be present. Lowering it below what is already planned is
 * allowed; the row reads as over-planned rather than refusing the edit.
 */
const patchSchema = z.object({
  servings: z.number().int().positive().nullable(),
})

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  let json: unknown
  try {
    json = await request.json()
  } catch {
    return NextResponse.json({ error: 'That is not JSON.' }, { status: 400 })
  }

  const parsed = patchSchema.safeParse(json)
  if (!parsed.success) {
    return NextResponse.json({ error: 'That is not a usable serving count.' }, { status: 400 })
  }

  try {
    const item = await setPlanItemServings(id, parsed.data.servings)
    return NextResponse.json(item)
  } catch {
    return NextResponse.json({ error: 'That item is no longer in the list.' }, { status: 404 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await removePick(id)
  return NextResponse.json({ ok: true })
}
