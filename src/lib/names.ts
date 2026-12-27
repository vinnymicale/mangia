/**
 * Name comparison shared by the server and the browser, so the form and the
 * database agree on when two names are the same thing.
 */

/** Canonical form used for uniqueness: lowercased, whitespace-collapsed. */
export function normalizeIngredientName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * What a name comes down to once spelling habits are set aside, so
 * "gluten free", "Gluten-Free" and "glutenfree" are recognised as one.
 */
export function looseKey(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

/** Rough singulars, enough to see that "yellow onions" shares a word with "onion". */
function stems(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1 && word !== 'and' && word !== 'or')
    .map((word) => word.replace(/(?<=(?:o|s|sh|ch|x))es$|(?<=[^s])s$/, ''))
}

/** How much of `candidate` is said in `name`, 0 to 1. */
export function nameSimilarity(name: string, candidate: string): number {
  const said = new Set(stems(name))
  const words = stems(candidate)
  if (words.length === 0) return 0
  return words.filter((word) => said.has(word)).length / words.length
}

/** Whether a line offers a choice: "spuds or sweet potato", or a note of "or ghee". */
export function offersChoice(ingredient: string, note: string | null): boolean {
  return /\S\s+or\s+\S/i.test(ingredient) || /^\W*or\s/i.test(note ?? '')
}

/**
 * The note for a line that can be made with something else instead: "or sweet
 * potatoes, diced". A note already naming one of them says it only once.
 */
export function noteAlternatives(note: string | null, others: string[]): string {
  const said = /^\W*or\s+([^,;(]+)[,;]?\s*/i.exec(note ?? '')
  const repeated = said !== null && others.some((other) => nameSimilarity(said[1], other) === 1)
  const rest = (repeated ? note!.slice(said[0].length) : (note ?? '')).trim()
  return [`or ${others.join(' or ')}`, rest].filter(Boolean).join(', ')
}
