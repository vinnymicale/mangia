import { NextResponse } from 'next/server'
import { z } from 'zod'
import { applySettings } from '@/lib/config'
import { BRANCH_PATH, listBranches, readBranch } from '@/lib/flyer/branches'
import { STORE_IDS, type StoreLocation } from '@/lib/flyer/stores'

const putSchema = z.union([
  z.strictObject({ store: z.enum(STORE_IDS) }),
  z.strictObject({ branch: z.string().regex(BRANCH_PATH) }),
  z.strictObject({ zip: z.string().regex(/^\d{5}$/) }),
])

const unavailable = (what: string, error: unknown) =>
  NextResponse.json(
    { error: `${what}: ${error instanceof Error ? error.message : 'unknown error'}.` },
    { status: 502 },
  )

/** Every Stop & Shop there is to choose from. */
export async function GET() {
  try {
    return NextResponse.json({ branches: await listBranches() })
  } catch (error) {
    return unavailable('The list of stores could not be loaded', error)
  }
}

/** Chooses the store prices come from, or which branch of it. */
export async function PUT(request: Request) {
  const parsed = putSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Expected a store, a branch or a ZIP code.' }, { status: 400 })
  }
  const choice = parsed.data
  if ('store' in choice) {
    await applySettings({ 'shop.store': choice.store })
    return NextResponse.json({ ok: true })
  }

  let location: StoreLocation
  if ('zip' in choice) location = { zip: choice.zip }
  else {
    try {
      location = await readBranch(choice.branch)
    } catch (error) {
      return unavailable('That store’s address could not be loaded', error)
    }
  }
  await applySettings({ 'shop.location': JSON.stringify(location) })
  return NextResponse.json({ ok: true })
}
