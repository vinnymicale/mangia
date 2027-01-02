import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getChosenStore } from '@/lib/config'
import { saveFlyer } from '@/lib/db/flyer'
import { FlyerUnavailableError, downloadFlyer } from '@/lib/flyer/download'
import { judgeMaybes } from '@/lib/flyer/judge'
import { FlyerFormatError, parseFlyer } from '@/lib/flyer/parse'
import { parseStopAndShop } from '@/lib/flyer/stopAndShop'

// No payload means "go and get it"; a payload is the same JSON, pasted by hand
// after the store refused the server.
const bodySchema = z.object({ payload: z.unknown().optional() })

export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Expected a "payload" or nothing.' }, { status: 400 })
  }

  const store = await getChosenStore()
  let payload = parsed.data.payload
  if (payload !== undefined && !store.ready) {
    return NextResponse.json({ error: `Choose which ${store.name} you shop at first.` }, { status: 409 })
  }
  if (payload === undefined) {
    try {
      payload = await downloadFlyer(store)
    } catch (error) {
      if (error instanceof FlyerUnavailableError) {
        return NextResponse.json({ error: error.message }, { status: 409 })
      }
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
    const read = store.id === 'stop-and-shop' ? parseStopAndShop : parseFlyer
    const result = await saveFlyer(read(payload), store)
    return NextResponse.json({ ...result, judged: await judgeMaybes() })
  } catch (error) {
    if (!(error instanceof FlyerFormatError)) throw error
    return NextResponse.json({ error: error.message }, { status: 422 })
  }
}
