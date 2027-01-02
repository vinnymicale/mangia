import { db } from './client'
import { getChosenStore } from '@/lib/config'
import type { ParsedFlyer, ParsedFlyerItem } from '@/lib/flyer/parse'
import { flyerStatus, pickFlyer } from '@/lib/flyer/pick'
import type { FlyerLoadResult } from '@/lib/flyer/flyer-shared'
import type { ChosenStore } from '@/lib/flyer/stores'

/** Enough to look back a month or two; older prices are no use to anyone. */
const KEEP_FLYERS = 4

function itemFields(item: ParsedFlyerItem) {
  return {
    name: item.name,
    description: item.description,
    department: item.department,
    priceText: item.priceText,
    savingsText: item.savingsText,
    unit: item.price?.unit ?? null,
    salePrice: item.price?.salePrice ?? null,
    regularPrice: item.price?.regularPrice ?? null,
    percentOff: item.price?.percentOff ?? item.percentOff ?? null,
    terms: item.terms ?? null,
    url: item.url,
  }
}

/** Only flyers for the chosen store and branch: another's prices are wrong here. */
async function ofChosenStore() {
  const { id, locationKey } = await getChosenStore()
  return { store: id, location: locationKey }
}

/**
 * Stores a flyer, or updates it when the same one is loaded again. Items keep
 * their row ids across a reload, because shopping list lines point at them.
 */
export async function saveFlyer(parsed: ParsedFlyer, from?: ChosenStore): Promise<FlyerLoadResult> {
  const { title, startsOn, endsOn } = parsed
  const { id: store, locationKey: location } = from ?? (await getChosenStore())

  const id = await db.$transaction(
    async (tx) => {
      const flyer = await tx.flyer.upsert({
        where: { store_location_startsOn_endsOn: { store, location, startsOn, endsOn } },
        create: { store, location, title, startsOn, endsOn },
        update: { title, fetchedAt: new Date() },
      })

      const existing = await tx.flyerItem.findMany({ where: { flyerId: flyer.id } })
      const byExternalId = new Map(existing.map((row) => [row.externalId, row]))
      const added = parsed.items.filter((item) => !byExternalId.has(item.externalId))

      for (const item of parsed.items) {
        const row = byExternalId.get(item.externalId)
        if (!row) continue
        byExternalId.delete(item.externalId)
        const fields = itemFields(item)
        const changed = (Object.keys(fields) as (keyof typeof fields)[]).some(
          (key) => fields[key] !== row[key],
        )
        if (changed) await tx.flyerItem.update({ where: { id: row.id }, data: fields })
      }
      await tx.flyerItem.createMany({
        data: added.map((item) => ({
          flyerId: flyer.id,
          externalId: item.externalId,
          ...itemFields(item),
        })),
      })
      // What is left was in the last copy and is not in this one.
      await tx.flyerItem.deleteMany({
        where: { id: { in: [...byExternalId.values()].map((row) => row.id) } },
      })

      const flyers = await tx.flyer.findMany({
        where: { store, location },
        orderBy: { startsOn: 'desc' },
        select: { id: true },
      })
      await tx.flyer.deleteMany({
        where: { id: { in: flyers.slice(KEEP_FLYERS).map((row) => row.id) } },
      })
      return flyer.id
    },
    // The first load writes several hundred rows; the default five seconds is
    // tight on a slow disk.
    { timeout: 30_000 },
  )

  return { id, title, items: parsed.items.length, skipped: parsed.skipped }
}

/** The flyer to shop a week from, with its items and how it sits against it. */
export async function getFlyerForWeek(weekStart: Date, today: Date) {
  const flyers = await db.flyer.findMany({
    where: await ofChosenStore(),
    select: { id: true, startsOn: true, endsOn: true },
  })
  const picked = pickFlyer(flyers, weekStart, today)
  if (!picked) return null
  const flyer = await db.flyer.findUnique({ where: { id: picked.id }, include: { items: true } })
  return flyer && { ...flyer, status: flyerStatus(flyer, weekStart, today) }
}

/** The newest flyer with everything in it, or null when none was ever loaded. */
export async function getLatestFlyer() {
  return db.flyer.findFirst({
    where: await ofChosenStore(),
    orderBy: { startsOn: 'desc' },
    include: { items: { orderBy: { name: 'asc' } } },
  })
}
