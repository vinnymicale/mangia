import { NextResponse } from 'next/server'
import { deleteQuickAdd, updateQuickAdd } from '@/lib/db/quickAdds'
import { quickAddSchema } from '../schema'

type Context = { params: Promise<{ id: string }> }

export async function PUT(request: Request, { params }: Context) {
  const parsed = quickAddSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'That is not a usable quick add.' }, { status: 400 })
  }
  const quickAdd = await updateQuickAdd((await params).id, parsed.data)
  if (quickAdd === null) {
    return NextResponse.json({ error: 'That quick add is no longer here.' }, { status: 404 })
  }
  return NextResponse.json(quickAdd)
}

export async function DELETE(_request: Request, { params }: Context) {
  await deleteQuickAdd((await params).id)
  return NextResponse.json({ ok: true })
}
