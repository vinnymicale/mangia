/**
 * The parts of the flyer model the browser needs. Apart from `db/flyer.ts` for
 * the same reason as `household-shared`: a client component importing from
 * there would pull the database layer into the bundle.
 */

/** One recipe ingredient beside one product that is, or may be, the same. */
export interface FlyerPairView {
  ingredientId: string
  ingredient: string
  externalId: string
  product: string
  /** Its page on the store's site, when the flyer gives one. */
  url: string | null
  description: string | null
  sale: string
  /** Who said so: the name rules, the cook, or the model. */
  decidedBy: 'rules' | 'cook' | 'ai'
  verdict: 'yes' | 'maybe' | 'no'
}

/** One recipe ingredient that is on sale, with every product it is on sale as. */
export interface FlyerDealView {
  ingredientId: string
  ingredient: string
  onList: boolean
  products: FlyerPairView[]
  recipes: { id: string; title: string; minutes: number }[]
}

export interface FlyerProductView {
  externalId: string
  name: string
  url: string | null
  description: string | null
  department: string
  sale: string
  onList: boolean
}

const plainName = (name: string) =>
  name.normalize('NFD').toLowerCase().replace(/\band\b/g, '').replace(/[^a-z]/g, '')

/** Counters the household does not shop from the flyer. */
const HIDDEN_DEPARTMENTS = new Set(
  [
    'Bakery', 'Beer & Wine', 'Cheese Shoppe', 'Delicatessen', 'Market’s Cafe', 'Market’s Kitchen',
    'Sushi',
  ].map(plainName),
)

/** Compared by letters alone, as the store's punctuation varies. */
export function isHiddenDepartment(department: string | null): boolean {
  return department !== null && HIDDEN_DEPARTMENTS.has(plainName(department))
}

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
  /** What has to be done to get it. */
  terms?: string | null
}

/**
 * The sale price in one line: "$8.99/lb, 25% off, with digital coupon". Falls back to the store's
 * own words when the price could not be read.
 */
export function formatSale(item: PricedItem): string {
  if (item.salePrice === null) return item.priceText || 'See store'
  const from = /& up/.test(item.priceText) ? 'from ' : ''
  const price = `${from}$${item.salePrice.toFixed(2)}${item.unit === 'pound' ? '/lb' : ''}`
  return [price, item.percentOff === null ? null : `${item.percentOff}% off`, item.terms]
    .filter(Boolean)
    .join(', ')
}

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** "Dec 13 – Dec 26". Flyer days are UTC midnights, so they format as UTC. */
export function formatFlyerDates(flyer: { startsOn: Date; endsOn: Date }): string {
  return `${DAY.format(flyer.startsOn)} – ${DAY.format(flyer.endsOn)}`
}
