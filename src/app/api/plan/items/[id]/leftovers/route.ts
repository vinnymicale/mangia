import { NextResponse } from 'next/server'
import { z } from 'zod'
import { PickError, replaceWithLeftovers } from '@/lib/db/weekPicks'

const bodySchema = z.object({ fromItemId: z.string().min(1) })

/** Drops this pick, and makes more of another one instead. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose a recipe to make more of.' }, { status: 400 })
  try {
    await replaceWithLeftovers((await params).id, parsed.data.fromItemId)
  } catch (error) {
    if (!(error instanceof PickError)) throw error
    return NextResponse.json({ error: error.message }, { status: 409 })
  }
  return NextResponse.json({ ok: true })
}
