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
