import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addSnack, addTypedSnack } from '@/lib/db/shoppingList'

const BodySchema = z.union([
  z.strictObject({ quickAddId: z.string().min(1) }),
  z.strictObject({ name: z.string().trim().min(1).max(120) }),
])

/** Puts a snack on the shopping list: a quick add, or anything typed. */
export async function POST(request: Request) {
  const parsed = BodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Expected a "quickAddId" or a "name".' }, { status: 400 })
  }
  if ('name' in parsed.data) await addTypedSnack(parsed.data.name)
  else if (!(await addSnack(parsed.data.quickAddId))) {
    return NextResponse.json({ error: 'That snack is no longer here.' }, { status: 404 })
  }
  return NextResponse.json({ ok: true }, { status: 201 })
}
