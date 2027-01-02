import { z } from 'zod'

/**
 * The stores a flyer can come from, and how a branch of one is written. No I/O,
 * so the browser can use it too.
 */

export const STORE_IDS = ['market-basket', 'stop-and-shop'] as const

export type StoreId = (typeof STORE_IDS)[number]

export const DEFAULT_STORE: StoreId = 'market-basket'

export const STORES: Record<StoreId, {
  name: string
  /** The store's own page for its current flyer. */
  flyerPage: string
  /** Its prices depend on the branch, so one has to be chosen. */
  hasLocations: boolean
}> = {
  'market-basket': {
    name: 'Market Basket',
    flyerPage: 'https://www.shopmarketbasket.com/weekly-flyer/',
    hasLocations: false,
  },
  'stop-and-shop': {
    name: 'Stop & Shop',
    flyerPage: 'https://stopandshop.com/savings/weekly-ad/grid-view',
    hasLocations: true,
  },
}

export function isStoreId(value: string): value is StoreId {
  return (STORE_IDS as readonly string[]).includes(value)
}

const LocationSchema = z.object({
  zip: z.string().regex(/^\d{5}$/),
  /** Missing when only a ZIP code was given. */
  address: z
    .object({ street: z.string().min(1), city: z.string().min(1), state: z.string().min(1) })
    .optional(),
})

export type StoreLocation = z.infer<typeof LocationSchema>

/** A saved location, or null for anything that is not one. */
export function parseLocation(raw: string | null): StoreLocation | null {
  if (raw === null) return null
  try {
    return LocationSchema.safeParse(JSON.parse(raw)).data ?? null
  } catch {
    return null
  }
}

/** "495 Southern Artery, Quincy, MA 02169", or "ZIP code 02169". */
export function formatLocation({ zip, address }: StoreLocation): string {
  return address ? `${address.street}, ${address.city}, ${address.state} ${zip}` : `ZIP code ${zip}`
}

/** The store prices come from. */
export interface ChosenStore {
  id: StoreId
  name: string
  /** Null when none is chosen yet, or the store has one flyer for all. */
  location: StoreLocation | null
  /** As saved on a flyer, to tell one branch's prices from another's. */
  locationKey: string
  /** False while a branch still has to be chosen. */
  ready: boolean
}

export function chosenStore(id: StoreId, saved: StoreLocation | null): ChosenStore {
  const { name, hasLocations } = STORES[id]
  const location = hasLocations ? saved : null
  return {
    id,
    name,
    location,
    locationKey: location ? formatLocation(location) : '',
    ready: !hasLocations || location !== null,
  }
}

/** A branch in the store's directory, before its page has been read. */
export interface Branch {
  /** Its path in the directory, such as "ma/quincy/495-southern-artery". */
  path: string
  label: string
}
