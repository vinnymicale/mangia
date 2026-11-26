import { NextResponse } from 'next/server'
import { deletePlanItem } from '@/lib/db/plan'

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await deletePlanItem(id)
  return NextResponse.json({ ok: true })
}
