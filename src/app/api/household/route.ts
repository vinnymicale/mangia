import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createMember, listMembers } from '@/lib/db/household'

const MAX_NAME = 40

const bodySchema = z.object({
  // Trimmed before the length check, so "   " is blank rather than three
  // characters. A lane needs a name to label it.
  name: z.string().trim().min(1).max(MAX_NAME),
})

export async function GET() {
  return NextResponse.json(await listMembers())
}

export async function POST(request: Request) {
  let json: unknown
  try {
    json = await request.json()
  } catch {
    return NextResponse.json({ error: 'That is not JSON.' }, { status: 400 })
  }

  const parsed = bodySchema.safeParse(json)
  if (!parsed.success) {
    return NextResponse.json({ error: 'That is not a usable name.' }, { status: 400 })
  }

  const member = await createMember(parsed.data.name)
  return NextResponse.json(member, { status: 201 })
}
