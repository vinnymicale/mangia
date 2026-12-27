import { NextResponse } from 'next/server'
import { listIngredientNames } from '@/lib/db/ingredients'

/** The library's vocabulary: what the recipe form checks and matches against. */
export async function GET() {
  return NextResponse.json({ ingredients: await listIngredientNames() })
}
