import { z } from 'zod'
import { parsePrice, type ParsedPrice } from './price'
import { cleanText } from './text'

export interface ParsedFlyerItem {
  externalId: string
  name: string
  description: string | null
  department: string | null
  priceText: string
  savingsText: string | null
  price: ParsedPrice | null
  /** For an offer with a discount but no price. */
  percentOff?: number | null
  /** What the price depends on, such as a digital coupon. */
  terms?: string | null
  /** Its page on the store's site. */
  url: string | null
}

export interface ParsedFlyer {
  title: string
  startsOn: Date
  endsOn: Date
  items: ParsedFlyerItem[]
  /** Products that did not have the expected shape. */
  skipped: number
}

/** The feed changed shape, or this is not the flyer at all. */
export class FlyerFormatError extends Error {}

const FlyerSchema = z.object({
  dates: z.object({ start_date: z.string(), end_date: z.string() }),
  title: z.string().nullish(),
  // Validated one at a time below: the endpoint is undocumented, and one odd
  // product should cost that product rather than the whole flyer.
  products: z.array(z.unknown()),
})

const text = z.string().nullish()

const ProductSchema = z.object({
  id: z.union([z.number(), z.string().min(1)]),
  name: z.string(),
  description: text,
  deal_pricing: text,
  deal_text: text,
  // Anything goes, so an odd link costs the link and not the product.
  link: z.unknown().optional(),
  departments: z.array(z.object({ name: z.string() })).nullish(),
})

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december',
]

/**
 * "December 13, 2026" as UTC midnight. Read by hand because `new Date` takes
 * that format as local time, which lands on the wrong day east of Greenwich.
 */
function parseDay(raw: string): Date | null {
  const match = /^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i.exec(raw.trim())
  if (!match) return null
  const month = MONTHS.indexOf(match[1].toLowerCase())
  const day = Number(match[2])
  if (month === -1) return null
  const date = new Date(Date.UTC(Number(match[3]), month, day))
  // February 30 rolls over into March rather than failing.
  return date.getUTCMonth() === month && date.getUTCDate() === day ? date : null
}

/** Only web addresses: this ends up in a link, and the flyer can be pasted in. */
function webAddress(raw: unknown): string | null {
  return typeof raw === 'string' && /^https?:\/\//i.test(raw) && URL.canParse(raw) ? raw : null
}

/** Reads the store's flyer JSON, whether it was fetched or pasted. */
export function parseFlyer(payload: unknown): ParsedFlyer {
  const flyer = FlyerSchema.safeParse(payload)
  if (!flyer.success) {
    throw new FlyerFormatError('That does not look like the Market Basket flyer.')
  }

  const startsOn = parseDay(flyer.data.dates.start_date)
  const endsOn = parseDay(flyer.data.dates.end_date)
  if (startsOn === null || endsOn === null || endsOn < startsOn) {
    throw new FlyerFormatError('The flyer does not say which dates it covers.')
  }

  // The feed lists a few products twice under one id. The first wins, since
  // the store's own page shows them in this order.
  const items = new Map<string, ParsedFlyerItem>()
  let skipped = 0
  for (const raw of flyer.data.products) {
    const product = ProductSchema.safeParse(raw)
    const name = product.success ? cleanText(product.data.name) : ''
    if (!product.success || name === '') {
      skipped += 1
      continue
    }
    const { id, description, deal_pricing, deal_text, departments, link } = product.data
    const externalId = String(id)
    if (items.has(externalId)) continue
    items.set(externalId, {
      externalId,
      name,
      description: cleanText(description) || null,
      department: cleanText(departments?.[0]?.name) || null,
      priceText: cleanText(deal_pricing),
      savingsText: cleanText(deal_text) || null,
      price: parsePrice(deal_pricing, deal_text),
      url: webAddress(link),
    })
  }
  if (items.size === 0) {
    throw new FlyerFormatError('The flyer has no products in it.')
  }

  return {
    title: cleanText(flyer.data.title) || 'Weekly Flyer',
    startsOn,
    endsOn,
    items: [...items.values()],
    skipped,
  }
}
