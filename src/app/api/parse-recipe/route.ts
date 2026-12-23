import { NextResponse } from 'next/server'
import { z } from 'zod'
import { structurePastedText } from '@/lib/import/pastedRecipe'

const BodySchema = z.object({ text: z.string().trim().min(1).max(100_000) })

/** Splits pasted text into a recipe draft. Nothing leaves the server. */
export async function POST(request: Request) {
  const parsed = BodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Expected a non-empty "text" field.' }, { status: 400 })
  }
  return NextResponse.json({ draft: structurePastedText(parsed.data.text) })
}
