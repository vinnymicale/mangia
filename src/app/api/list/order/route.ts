import { NextResponse } from 'next/server'
import { z } from 'zod'
import { moveItem } from '@/lib/db/shoppingList'

const PatchSchema = z.object({
  itemId: z.string().min(1),
  /** The line it goes after, or null for the front of the list or section. */
  afterId: z.string().min(1).nullable(),
  /** The section it goes to, or null when the list is shown as added. */
  aisle: z.string().trim().min(1).max(60).nullable(),
})

/** Moves one line. Relative, so two people rearranging do not undo each other. */
export async function PATCH(request: Request) {
  const parsed = PatchSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Expected "itemId", "afterId" and "aisle".' }, { status: 400 })
  }
  const { itemId, afterId, aisle } = parsed.data
  if (!(await moveItem(itemId, afterId, aisle))) {
    return NextResponse.json({ error: 'That item is no longer on the list.' }, { status: 404 })
  }
  return NextResponse.json({ ok: true })
}
