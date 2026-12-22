import { z } from 'zod'
import { readList } from './nutrition'

/** Prompt and response parsing for the flyer, shared by both providers. */

export interface FlyerPair {
  ingredient: string
  product: string
  description: string | null
}

export const FLYER_PAIRS_PROMPT = `You check whether a product in a grocery store flyer is what a recipe ingredient means.
The input is a JSON array of {"ingredient":string,"product":string,"description":string|null}.
Return ONLY valid JSON: {"same":[true|false|null]}, one entry per input item, in order.

Rules:
- true only if a cook could buy the product and use it as the ingredient with no
  change to the recipe beyond cutting it up.
- false if it is a different food, cut, variety or preparation.
- null if you cannot tell from the text. A wrong true is worse than a null.`

export function flyerPairsMessage(pairs: FlyerPair[]): string {
  return JSON.stringify(pairs)
}

export function parseFlyerPairs(raw: string, pairs: FlyerPair[]): (boolean | null)[] {
  return z.array(z.boolean().nullable()).parse(readList(raw, 'same', pairs.length))
}
