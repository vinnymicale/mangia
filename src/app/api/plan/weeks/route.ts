import { NextResponse } from 'next/server'
import { listPastWeeks } from '@/lib/db/planHistory'

const PAGE = 10
const MAX = 500

/** Earlier weeks, newest first. `limit` grows as the cook asks for more. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const limit = Number(params.get('limit') ?? PAGE)
  return NextResponse.json(
    await listPastWeeks(new Date(), {
      query: params.get('q') ?? '',
      favorites: params.get('favorites') === '1',
      limit: Number.isInteger(limit) && limit > 0 ? Math.min(limit, MAX) : PAGE,
    }),
  )
}
