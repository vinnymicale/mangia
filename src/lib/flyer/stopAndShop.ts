import { z } from 'zod'
import { categorize } from '@/lib/db/categories'
import { FlyerFormatError, type ParsedFlyer, type ParsedFlyerItem } from './parse'
import { cleanText } from './text'

const text = z.string().nullish()
const amount = z.coerce.number().positive().nullish().catch(null)

const FlyerSchema = z.object({
  flyer: z.object({ name: text, valid_from: z.string(), valid_to: z.string() }),
  // As with Market Basket, one odd product costs only itself.
  items: z.array(z.unknown()),
})

const ItemSchema = z.object({
  name: z.string(),
  description: text,
  /** "2/" ahead of a price for two. */
  pre_price_text: text,
  current_price: amount,
  /** "/lb.", "/ea.", "when you buy 2" */
  price_text: text,
  sale_story: text,
  dollars_off: amount,
  percent_off: amount,
})

type Item = z.infer<typeof ItemSchema>

/** The day written in the store's own time zone, as UTC midnight. */
function parseDay(raw: string): Date | null {
  const day = /^\d{4}-\d{2}-\d{2}(?=T|$)/.exec(raw)?.[0]
  const date = new Date(`${day}T00:00:00Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

const slug = (raw: string) =>
  raw.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/**
 * The store's own search for a product. Flipp gives no product pages, and one
 * entry often covers a whole range, which a search shows all of. A slash would
 * end the address early.
 */
const searchUrl = (name: string) =>
  `https://stopandshop.com/product-search/${encodeURIComponent(name.replace(/\//g, ' '))}`

const toCents = (value: number) => Number(value.toFixed(2))
const dollars = (value: number) => `$${Number.isInteger(value) ? value : value.toFixed(2)}`

/**
 * The offer in the flyer's words, without the shouting, the legal tail, or
 * loyalty points, which are not a price. Empty when nothing else is left.
 */
function offerOf(story: string): string {
  const offer = story
    .replace(/,?\s*\bEarn\b.*$/i, '')
    .replace(/\s*OF EQUAL OR LESSER VALUE/i, '')
    .replace(/^(SALE|LOW PRICE|DEAL LOCK)\b\s*/i, '')
    .replace(/\/ea?\.?$/i, '')
    .replace(/\b[A-Z]{2,}\b/g, (word) => word.toLowerCase())
    .trim()
  return offer.charAt(0).toUpperCase() + offer.slice(1)
}

/** What has to be done to get the price, or null when nothing does. */
function termsOf(priceText: string, story: string): string | null {
  const both = `${priceText} ${story}`
  // "FREE baguette when you buy 2" is a gift on top, not the price's condition.
  const quantity = /when you buy (\d+)/i.exec(/\bfree\b/i.test(story) ? priceText : both)
  const terms = [
    /digital coupon/i.test(both) ? 'with digital coupon' : null,
    quantity && !/\bearn\b/i.test(story) ? `when you buy ${quantity[1]}` : null,
  ].filter((term) => term !== null)
  return terms.length > 0 ? terms.join(', ') : null
}

/** "Buy 2 get 1 free" is a third off when all three cost the same. */
function freeShare(offer: string): number | null {
  const deal = /^buy (\d+) get (\d+) free/i.exec(offer)
  if (!deal) return null
  const [bought, free] = [Number(deal[1]), Number(deal[2])]
  return Math.round((free / (bought + free)) * 100)
}

/** Null for something that is not an offer on a product, such as a banner. */
function readItem(item: Item): Omit<ParsedFlyerItem, 'externalId'> | null {
  const name = cleanText(item.name)
  const story = cleanText(item.sale_story)
  const after = cleanText(item.price_text)
  const offer = offerOf(story)
  const total = item.current_price ?? null
  if (name === '' || (total === null && offer === '')) return null

  const count = Number(/^(\d+)\s*\//.exec(cleanText(item.pre_price_text))?.[1] ?? 1)
  const perPound = /\/\s*lb/i.test(after)
  // Savings on "2/$3" are quoted for the pair, as the price is.
  const before = total !== null && item.dollars_off ? total + item.dollars_off : null
  const percentOff =
    total !== null && before !== null
      ? Math.round((1 - total / before) * 100)
      : item.percent_off
        ? Math.round(item.percent_off)
        : total === null
          ? freeShare(offer)
          : null

  return {
    name,
    // The store's own item numbers turn up in the small print.
    description: cleanText(item.description).replace(/\b\d{7}\b/g, '').trim() || null,
    department: departmentOf(name),
    priceText:
      total === null
        ? offer
        : `${count > 1 ? `${count}/` : ''}${dollars(total)}${perPound ? '/lb' : ''}`,
    savingsText: story || null,
    price:
      total === null || count < 1
        ? null
        : {
            unit: perPound ? 'pound' : 'each',
            salePrice: toCents(total / count),
            regularPrice: before === null ? null : toCents(before / count),
            percentOff,
          },
    percentOff,
    terms: total === null ? null : termsOf(after, story),
    url: searchUrl(name),
  }
}

/** Guessed from the name, as Flipp does not say. */
function departmentOf(name: string): string | null {
  const guess = categorize(name.toLowerCase())
  // "Bakery" is a counter the Flyer tab leaves out; this is the bread aisle.
  return guess === 'Bakery' ? 'Bread & bakery' : guess
}

/** Reads what `downloadStopAndShop` put together from Flipp. */
export function parseStopAndShop(payload: unknown): ParsedFlyer {
  const parsed = FlyerSchema.safeParse(payload)
  if (!parsed.success) {
    throw new FlyerFormatError('That does not look like the Stop & Shop flyer.')
  }
  const { flyer } = parsed.data
  const startsOn = parseDay(flyer.valid_from)
  const endsOn = parseDay(flyer.valid_to)
  if (startsOn === null || endsOn === null || endsOn < startsOn) {
    throw new FlyerFormatError('The flyer does not say which dates it covers.')
  }

  // The flyer prints some products on two pages, worded slightly differently.
  const products = new Map<string, Omit<ParsedFlyerItem, 'externalId'>>()
  let skipped = 0
  for (const raw of parsed.data.items) {
    const item = ItemSchema.safeParse(raw)
    if (!item.success) {
      skipped += 1
      continue
    }
    const product = readItem(item.data)
    if (product === null) continue
    const key = `${slug(product.name)} ${product.priceText}`
    if (!products.has(key)) products.set(key, product)
  }
  if (products.size === 0) {
    throw new FlyerFormatError('The flyer has no products in it.')
  }

  // Flipp numbers every item anew each week, and answers about matches are kept
  // by id, so the name stands in for one. Names used twice add the small print.
  const times = new Map<string, number>()
  for (const { name } of products.values()) times.set(slug(name), (times.get(slug(name)) ?? 0) + 1)
  const items = new Map<string, ParsedFlyerItem>()
  for (const product of products.values()) {
    const name = slug(product.name)
    const base = times.get(name) === 1 ? name : `${name}:${slug(product.description ?? '')}`
    const externalId = items.has(base) ? `${base}:${slug(product.priceText)}` : base
    items.set(externalId, { externalId, ...product })
  }

  return {
    title: cleanText(flyer.name) || 'Weekly Ad',
    startsOn,
    endsOn,
    items: [...items.values()],
    skipped,
  }
}
