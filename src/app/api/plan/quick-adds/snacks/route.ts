import { NextResponse } from 'next/server'
import { addSnackIdeas } from '@/lib/db/quickAdds'

/** Adds the snack ideas that are not quick adds yet. */
export async function POST() {
  return NextResponse.json({ added: await addSnackIdeas() })
}
