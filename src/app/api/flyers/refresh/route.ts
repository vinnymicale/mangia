import { NextResponse } from 'next/server'
import { z } from 'zod'
import { flyerUrl } from '@/lib/config'
import { saveFlyer } from '@/lib/db/flyer'
import { judgeMaybes } from '@/lib/flyer/judge'
import { FlyerFormatError, parseFlyer } from '@/lib/flyer/parse'
import { guardedFetch } from '@/lib/import/fetchGuard'

const TIMEOUT_MS = 20_000

// No payload means "go and get it"; a payload is the same JSON, pasted by hand
// after the store refused the server.
const bodySchema = z.object({ payload: z.unknown().optional() })

async function download(): Promise<unknown> {
  const response = await guardedFetch(flyerUrl(), {
    accept: 'application/json',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  return response.json()
}

export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Expected a "payload" or nothing.' }, { status: 400 })
  }

  let payload = parsed.data.payload
  if (payload === undefined) {
    try {
      payload = await download()
    } catch (error) {
      const reason =
        error instanceof SyntaxError
          ? 'the answer was not JSON'
          : error instanceof Error && error.name === 'TimeoutError'
            ? 'it took too long to answer'
            : error instanceof Error
              ? error.message
              : 'unknown error'
      return NextResponse.json(
        { error: `The flyer could not be downloaded: ${reason}.` },
        { status: 502 },
      )
    }
  }

  try {
    const result = await saveFlyer(parseFlyer(payload))
    return NextResponse.json({ ...result, judged: await judgeMaybes() })
  } catch (error) {
    if (!(error instanceof FlyerFormatError)) throw error
    return NextResponse.json({ error: error.message }, { status: 422 })
  }
}
