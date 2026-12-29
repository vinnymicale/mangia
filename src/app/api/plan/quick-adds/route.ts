import { NextResponse } from 'next/server'
import { createQuickAdd } from '@/lib/db/quickAdds'
import { quickAddSchema } from './schema'

export async function POST(request: Request) {
  const parsed = quickAddSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'That is not a usable quick add.' }, { status: 400 })
  }
  return NextResponse.json(await createQuickAdd(parsed.data), { status: 201 })
}
