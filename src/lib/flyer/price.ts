import { cleanText } from './text'

export interface ParsedPrice {
  unit: 'pound' | 'each'
  salePrice: number
  regularPrice: number | null
  percentOff: number | null
}

/**
 * Above this, a discount on something not sold by weight is taken to be a
 * savings figure quoted for several units ("99¢, save $2"), not a real price
 * cut. Meat by the pound is exempt: it really is marked down that far.
 */
const SUSPECT_DISCOUNT = 0.6

function money(text: string): number | null {
  const cents = /^(\d+(?:\.\d+)?)\s*¢/.exec(text)
  if (cents) return Number(cents[1]) / 100
  const dollars = /^\$?(\d+(?:\.\d+)?)/.exec(text)
  return dollars ? Number(dollars[1]) : null
}

function toCents(value: number): number {
  return Number(value.toFixed(2))
}

/**
 * Reads the flyer's two price strings: what it costs now and how much that
 * saves. Null when the price cannot be read, which leaves the printed text as
 * the only thing shown. Nothing here guesses.
 */
export function parsePrice(
  priceText: string | null | undefined,
  savingsText: string | null | undefined,
): ParsedPrice | null {
  const price = cleanText(priceText).toLowerCase()
  const savings = cleanText(savingsText).toLowerCase()

  const bundle = /^(\d+)\s*(?:for|\/)\s*\$?(\d+(?:\.\d+)?)/.exec(price)
  const count = bundle ? Number(bundle[1]) : 1
  const total = bundle ? Number(bundle[2]) : money(price)
  if (total === null || total <= 0 || count <= 0) return null

  const perPound = /\blb\b/.test(price)
  const sale = total / count

  // "Up to 70¢" is the best case across a range of products, so it says
  // nothing about any one of them.
  const saved = /^up to\b/.test(savings) ? null : money(savings)
  // Savings on an "N for $X" deal are quoted for the whole bundle.
  const regular = saved === null || saved <= 0 ? null : (total + saved) / count
  const discount = regular === null ? null : 1 - sale / regular
  const suspect = discount !== null && !perPound && discount > SUSPECT_DISCOUNT

  return {
    unit: perPound ? 'pound' : 'each',
    salePrice: toCents(sale),
    regularPrice: regular === null || suspect ? null : toCents(regular),
    percentOff: discount === null || suspect ? null : Math.round(discount * 100),
  }
}
