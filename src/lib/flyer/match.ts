/**
 * Decides whether a flyer product is the thing a recipe asks for, from the
 * words in the two names.
 *
 * A wrong match is worse than a missed one: it sends the cook to the store for
 * something that is not on sale. So anything short of every word lining up is
 * "maybe" at best, and a maybe is asked about rather than acted on.
 */

export type Verdict = 'yes' | 'maybe' | 'no'

export interface Product {
  name: string
  description: string | null
}

const words = (text: string) => text.split(' ')

const IRREGULAR: Record<string, string> = {
  potatoes: 'potato', tomatoes: 'tomato', leaves: 'leaf', loaves: 'loaf',
  cookies: 'cookie',
}

function singular(word: string): string {
  if (IRREGULAR[word]) return IRREGULAR[word]
  if (word.endsWith('ies')) return word.replace(/ies$/, 'y')
  // "asparagus", "swiss" and "couscous" are not plurals.
  return /(ss|us|is)$/.test(word) ? word : word.replace(/s$/, '')
}

/** Two spellings or two names for one thing, folded to the first. */
const SAME: Record<string, string> = { brussel: 'brussels', portion: 'fillet' }

const canonical = (word: string) => SAME[singular(word)] ?? singular(word)
const wordSet = (text: string) => new Set(words(text).map(canonical))

// Words that say nothing about which food it is.
const STOP = new Set(words(
  'fresh the and or with of in a boneless skinless organic natural all large jumbo small baby ' +
  'whole trimmed wild grass fed center farm raised market basket quality value pack pkg style ' +
  'raw plain canned microwave',
))

// A product carrying one of these is a different food unless the ingredient
// says it too: a chicken pie is not chicken.
const FORM = wordSet(
  'pie nugget patty breaded soup broth stock sauce chip dip cake cracker kit platter tray juice ' +
  'cider drink soda seasoning mix bread bagel cookie ice cream topping dried mashed stuffed wing ' +
  'drumstick sausage bacon ham jerky burger meatball ravioli tortellini wrap wrapper wrapped ring ' +
  'smoked cocktail pesto stuffing butter oil vinegar dressing hummus cooked marinade rangoon cube ' +
  'rib roast pastry nog shell flour gravy spread sushi roll tempura sub dinner frank fryer ' +
  'rotisserie kitchen syrup pilaf blend fried',
)

// Two different animals are never the same purchase, and an ingredient that
// names none is not meat.
const ANIMAL = wordSet(
  'chicken turkey beef pork lamb bison salmon cod trout pollock haddock tuna tilapia shrimp ' +
  'scallop crab lobster',
)
const CUT = wordSet('breast thigh tenderloin loin chop leg ground sirloin ribeye stew')
const COLOR = wordSet('red green yellow white brown black')

// Missing one of these leaves the same food in another variety or shape, which
// is a question for the cook rather than a no.
const SOFT = new Set([
  ...CUT, ...COLOR,
  ...wordSet('floret kernel shredded shred diced fingerling russet atlantic hot mild fillet'),
])

const GLUTEN_FREE = /gluten[- ]free/i
const DAIRY_FREE = /dairy[- ]free|vegan|plant[- ]based/i
const DIET_WORDS = /gluten[- ]free|dairy[- ]free|vegan|plant[- ]based/gi

function tokens(name: string): string[] {
  const text = name
    .replace(DIET_WORDS, ' ')
    .toLowerCase()
    .replace(/\brib[- ]eyes?\b/g, 'ribeye')
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
  const kept = words(text.replace(/\s+/g, ' ').trim())
    .filter((word) => word !== '')
    .filter((word) => !STOP.has(singular(word)))
    .map(canonical)
  return [...new Set(kept)]
}

interface Prepared {
  words: string[]
  glutenFree: boolean
  dairyFree: boolean
}

/** Done once per name: a flyer is several hundred products per ingredient. */
export function prepareIngredient(name: string): Prepared {
  return {
    words: tokens(name),
    glutenFree: GLUTEN_FREE.test(name),
    dairyFree: DAIRY_FREE.test(name),
  }
}

export function prepareProduct(product: Product): Prepared {
  // The label claim is as often in the small print as in the name.
  const text = `${product.name} ${product.description ?? ''}`
  return {
    words: tokens(product.name),
    glutenFree: GLUTEN_FREE.test(text),
    dairyFree: DAIRY_FREE.test(text),
  }
}

/** Both name one of the group, and not the same one. */
function clash(group: Set<string>, a: string[], b: string[]): boolean {
  const inA = a.filter((word) => group.has(word))
  const inB = b.filter((word) => group.has(word))
  return inA.length > 0 && inB.length > 0 && !inA.some((word) => inB.includes(word))
}

export function comparePrepared(ingredient: Prepared, product: Prepared): Verdict {
  if (ingredient.glutenFree && !product.glutenFree) return 'no'
  if (ingredient.dairyFree && !product.dairyFree) return 'no'

  const want = ingredient.words
  const have = product.words
  if (want.length === 0) return 'no'

  const animals = have.filter((word) => ANIMAL.has(word))
  if (animals.length > 0 && !animals.some((word) => want.includes(word))) return 'no'
  if (clash(CUT, want, have) || clash(COLOR, want, have)) return 'no'
  if (have.some((word) => FORM.has(word) && !want.includes(word))) return 'no'

  const missing = want.filter((word) => !have.includes(word))
  if (missing.length === 0) return 'yes'
  // Corn is sweet corn unless it says otherwise; a sweet potato is not a potato.
  const soft = (word: string) => SOFT.has(word) || (word === 'sweet' && want.includes('corn'))
  return missing.length < want.length && missing.every(soft) ? 'maybe' : 'no'
}

export function matchProduct(ingredient: string, product: Product): Verdict {
  return comparePrepared(prepareIngredient(ingredient), prepareProduct(product))
}
