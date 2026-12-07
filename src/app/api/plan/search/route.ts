import { NextResponse } from 'next/server'
import { db } from '@/lib/db/client'
import { searchRecipes } from '@/lib/db/search'

/** Names only: the planner's list never shows ingredients. */
export async function GET(request: Request) {
  const query = (new URL(request.url).searchParams.get('q') ?? '').trim()
  if (query === '') return NextResponse.json({ results: [] })

  const ids = await searchRecipes(query)
  if (ids.length === 0) return NextResponse.json({ results: [] })

  const recipes = await db.recipe.findMany({
    where: { id: { in: ids } },
    // Servings travels with the result so adding a recipe to the week carries
    // the count it was saved with, rather than making the cook retype it.
    select: { id: true, title: true, servings: true },
  })

  // FTS returns ids in relevance order; findMany does not preserve it.
  const byId = new Map(recipes.map((r) => [r.id, r]))
  const results = ids.map((id) => byId.get(id)).filter((r) => r !== undefined)
  return NextResponse.json({ results })
}
