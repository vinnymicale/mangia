import { NextResponse } from 'next/server'
import { z } from 'zod'
import { clearVerdict, saveCookVerdict } from '@/lib/db/flyerMatch'

const keySchema = z.object({ externalId: z.string().min(1), ingredientId: z.string().min(1) })
const putSchema = keySchema.extend({ verdict: z.enum(['yes', 'no']) })

/** The cook says whether a product is the ingredient. */
export async function PUT(request: Request) {
  const parsed = putSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'That is not a usable answer.' }, { status: 400 })
  }
  const { verdict, ...key } = parsed.data
  if (!(await saveCookVerdict(key, verdict))) {
    return NextResponse.json({ error: 'That ingredient no longer exists.' }, { status: 404 })
  }
  return NextResponse.json({ ok: true })
}

/** Forgets an answer, whoever gave it. */
export async function DELETE(request: Request) {
  const parsed = keySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'That is not a usable answer.' }, { status: 400 })
  }
  await clearVerdict(parsed.data)
  return NextResponse.json({ ok: true })
}
