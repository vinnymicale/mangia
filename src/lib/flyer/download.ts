import { flippUrl, flyerUrl } from '@/lib/config'
import { guardedFetch } from '@/lib/import/fetchGuard'
import type { ChosenStore } from './stores'

/** The flyer could not be had, for a reason worth telling the cook as it is. */
export class FlyerUnavailableError extends Error {}

const TIMEOUT_MS = 20_000
/** Stop & Shop's is several hundred requests rather than one. */
const LONG_TIMEOUT_MS = 90_000
const AT_ONCE = 6

const STOP_AND_SHOP_MERCHANT = 2393

async function getJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await guardedFetch(url, { accept: 'application/json', signal })
  return response.json()
}

interface FlippFlyer {
  id: number
  name: string
  merchant_id: number
  valid_from: string
  valid_to: string
}

/**
 * Stop & Shop's site refuses servers, but Flipp publishes its weekly ad.
 *
 * Each product is asked for by itself because the flyer's own list leaves out
 * the "2/" ahead of a price: two for $5 reads there as $5 each.
 */
async function downloadStopAndShop(zip: string): Promise<unknown> {
  const signal = AbortSignal.timeout(LONG_TIMEOUT_MS)
  const api = (path: string, query = '') => getJson(`${flippUrl()}/${path}?locale=en-us${query}`, signal)

  const { flyers = [] } = (await api('flyers', `&postal_code=${zip}`)) as { flyers?: FlippFlyer[] }
  const now = Date.now()
  const running = flyers.filter(
    (flyer) =>
      flyer.merchant_id === STOP_AND_SHOP_MERCHANT &&
      Date.parse(flyer.valid_from) <= now &&
      Date.parse(flyer.valid_to) >= now,
  )
  const flyer = running.find(({ name }) => /weekly/i.test(name)) ?? running[0]
  if (!flyer) {
    throw new FlyerUnavailableError(`There is no current Stop & Shop flyer for ZIP code ${zip}.`)
  }

  const { items: listed = [] } = (await api(`flyers/${flyer.id}`)) as { items?: { id: number }[] }
  const items: unknown[] = new Array(listed.length).fill(null)
  let next = 0
  async function work() {
    while (next < listed.length) {
      const index = next++
      const read = () =>
        api(`items/${listed[index].id}`).then((answer) => (answer as { item?: unknown }).item ?? null)
      // One more try, then it is left out and counted as unreadable.
      items[index] = await read().catch(() => (signal.aborted ? null : read().catch(() => null)))
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work))
  signal.throwIfAborted()

  // A few missing is a hiccup. Many is a flyer that would mislead.
  if (items.filter((item) => item === null).length > listed.length / 10) {
    throw new Error('too many products could not be read')
  }
  return { flyer, items }
}

/** The store's current flyer, in whatever shape its parser reads. */
export async function downloadFlyer(store: ChosenStore): Promise<unknown> {
  if (store.id === 'market-basket') return getJson(flyerUrl(), AbortSignal.timeout(TIMEOUT_MS))
  if (store.location === null) {
    throw new FlyerUnavailableError(`Choose which ${store.name} you shop at first.`)
  }
  return downloadStopAndShop(store.location.zip)
}
