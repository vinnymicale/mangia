/**
 * The parts of the flyer model the browser needs. Apart from `db/flyer.ts` for
 * the same reason as `household-shared`: a client component importing from
 * there would pull the database layer into the bundle.
 */

/** What loading a flyer answers with. */
export interface FlyerLoadResult {
  id: string
  title: string
  items: number
  /** Products the parser could not read, left out of the flyer. */
  skipped: number
}

export interface PricedItem {
  priceText: string
  unit: string | null
  salePrice: number | null
  percentOff: number | null
}

/**
 * The sale price in one line: "$8.99/lb, 25% off". Falls back to the store's
 * own words when the price could not be read.
 */
export function formatSale(item: PricedItem): string {
  if (item.salePrice === null) return item.priceText || 'See store'
  const from = /& up/.test(item.priceText) ? 'from ' : ''
  const price = `${from}$${item.salePrice.toFixed(2)}${item.unit === 'pound' ? '/lb' : ''}`
  return item.percentOff === null ? price : `${price}, ${item.percentOff}% off`
}

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** "Dec 13 – Dec 26". Flyer days are UTC midnights, so they format as UTC. */
export function formatFlyerDates(flyer: { startsOn: Date; endsOn: Date }): string {
  return `${DAY.format(flyer.startsOn)} – ${DAY.format(flyer.endsOn)}`
}
