import { NextResponse } from 'next/server'
import { z } from 'zod'
import { setFavorite } from '@/lib/db/recipes'

const BodySchema = z.object({ favorite: z.boolean() })

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const parsed = BodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Expected "favorite".' }, { status: 400 })
  }
  if (!(await setFavorite(id, parsed.data.favorite))) {
    return NextResponse.json({ error: 'No such recipe.' }, { status: 404 })
  }
  return NextResponse.json({ favorite: parsed.data.favorite })
}
