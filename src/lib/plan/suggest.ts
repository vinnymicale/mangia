import type { DietConfig } from '@/lib/config'

/**
 * Ranks the library for one week's shop. Pure: everything it weighs is passed
 * in, so a ranking can be explained and tested without a database.
 */

/** Every number the ranking turns on, in one place to tune. */
export const WEIGHTS = {
  /** A discount this deep counts in full; anything less counts in proportion. */
  fullDiscount: 50,
  /** What a sale with no stated discount is taken to be: half of 20% off. */
  unknownDiscount: 10,
  mainProtein: 40,
  otherIngredient: 8,
  otherIngredientsCap: 24,
  protein: { atLeast: 30, points: 6 },
  fiber: { atLeast: 8, points: 4 },
  sugar: { over: 12, points: -4 },
  usedWithin: [
    { days: 14, points: -25 },
    { days: 28, points: -10 },
  ],
  /** Taken off for each dish already picked with the same protein. */
  repeatProtein: -12,
} as const

const DAY_MS = 86_400_000

export interface SuggestRecipe {
  id: string
  title: string
  tags: string[]
  /** In recipe order: the first meat is the main one. */
  ingredients: { id: string; name: string; category: string | null }[]
  /** Per serving. Null when it is not known per serving. */
  nutrition: { protein: number | null; fiber: number | null; sugar: number | null } | null
  lastUsed: { on: Date; how: 'cooked' | 'planned' } | null
}

export interface Sale {
  percentOff: number | null
  /** "$8.99/lb, 25% off" */
  text: string
}

export interface SuggestInput {
  recipes: SuggestRecipe[]
  /** By ingredient id. Certain matches only. */
  sales: Map<string, Sale>
  /** Always in the cupboard, so a sale on one is no reason to cook. */
  stapleIds: Set<string>
  /** Recipes already in the week. */
  pickedIds: Set<string>
  diet: DietConfig
  /** The day being planned for, which "14 days ago" counts back from. */
  on: Date
  limit: number
}

export interface Suggestion {
  id: string
  title: string
  score: number
  reasons: string[]
}

export interface HiddenRecipe {
  id: string
  title: string
  reason: string
}

const slug = (text: string) => text.trim().toLowerCase().replace(/[\s_]+/g, '-')

/** Why the diet settings rule a recipe out, or null when they do not. */
export function dietProblem(
  recipe: Pick<SuggestRecipe, 'tags' | 'ingredients'>,
  diet: DietConfig,
): string | null {
  const tags = new Set(recipe.tags.map(slug))
  const missing = diet.required.filter((tag) => !tags.has(slug(tag)))
  if (missing.length > 0) return `Not tagged ${missing.join(' or ')}`

  for (const word of diet.avoid) {
    // Whole words, so avoiding "egg" does not rule out eggplant.
    const pattern = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:s|es)?\\b`, 'i')
    const found = recipe.ingredients.find((ingredient) => pattern.test(ingredient.name))
    if (found) return `Contains ${found.name}`
  }
  return null
}

const PLANT_PROTEIN = /\b(beans?|lentils?|tofu|tempeh)\b/
// A vegetable and a stock both carry a protein's name without being one.
const NOT_PLANT_PROTEIN = /\bgreen beans?\b/
const NOT_MEAT = /\b(broth|stock|bouillon)\b/

function mainProtein(recipe: SuggestRecipe) {
  return (
    recipe.ingredients.find((i) => i.category === 'Meat & Seafood' && !NOT_MEAT.test(i.name)) ??
    recipe.ingredients.find((i) => PLANT_PROTEIN.test(i.name) && !NOT_PLANT_PROTEIN.test(i.name)) ??
    null
  )
}

const FAMILIES: [RegExp, string][] = [
  [/\bchicken\b/, 'chicken'],
  [/\bturkey\b/, 'turkey'],
  [/\b(pork|bacon|ham|prosciutto|pancetta)\b/, 'pork'],
  [/\bbison\b/, 'bison'],
  [/\blamb\b/, 'lamb'],
  [/\b(beef|steak|sirloin|ribeye|brisket|filet mignon)\b/, 'beef'],
  [/\bbeans?\b/, 'beans'],
  [/\blentils?\b/, 'lentils'],
]

/**
 * What a protein counts as when spreading them over a week. Breasts and thighs
 * are separate ingredients and both are chicken for dinner.
 */
function proteinFamily(name: string): string {
  return FAMILIES.find(([pattern]) => pattern.test(name))?.[1] ?? name
}

/** 0 to 1: how much of a full-strength sale this is. */
function saleStrength(sale: Sale): number {
  return Math.min(1, (sale.percentOff ?? WEIGHTS.unknownDiscount) / WEIGHTS.fullDiscount)
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function historyOf(recipe: SuggestRecipe, on: Date): { points: number; reason: string | null } {
  if (recipe.lastUsed === null) return { points: 0, reason: null }
  const { how } = recipe.lastUsed
  // Something cooked after the week began is as recent as it gets.
  const days = Math.max(0, Math.floor((on.getTime() - recipe.lastUsed.on.getTime()) / DAY_MS))
  const points = WEIGHTS.usedWithin.find((band) => days <= band.days)?.points ?? 0
  if (days < 14) {
    const ago = days === 0 ? 'this week' : days === 1 ? 'a day earlier' : `${days} days earlier`
    return { points, reason: `${capitalize(how)} ${ago}` }
  }
  return { points, reason: `Not ${how} in ${Math.floor(days / 7)} weeks` }
}

interface Scored {
  recipe: SuggestRecipe
  protein: string | null
  score: number
  reasons: string[]
}

function scoreRecipe(recipe: SuggestRecipe, input: SuggestInput): Scored {
  const main = mainProtein(recipe)
  const reasons: string[] = []
  let score = 0

  const mainSale = main ? input.sales.get(main.id) : undefined
  if (main && mainSale) {
    score += WEIGHTS.mainProtein * saleStrength(mainSale)
    reasons.push(`${capitalize(main.name)} ${mainSale.text}`)
  }

  let others = 0
  // An ingredient listed twice is still one thing to buy.
  const seen = new Set(main ? [main.id] : [])
  const onSale = recipe.ingredients.flatMap((ingredient) => {
    const sale = input.sales.get(ingredient.id)
    if (!sale || seen.has(ingredient.id) || input.stapleIds.has(ingredient.id)) return []
    seen.add(ingredient.id)
    return [{ ingredient, sale }]
  })
  // Best first, so the reasons lead with what matters.
  onSale.sort((a, b) => saleStrength(b.sale) - saleStrength(a.sale))
  for (const { ingredient, sale } of onSale) {
    others += WEIGHTS.otherIngredient * saleStrength(sale)
    reasons.push(`${capitalize(ingredient.name)} ${sale.text}`)
  }
  score += Math.min(WEIGHTS.otherIngredientsCap, others)

  const history = historyOf(recipe, input.on)
  score += history.points
  if (history.reason !== null) reasons.push(history.reason)

  const { protein = null, fiber = null, sugar = null } = recipe.nutrition ?? {}
  const prefers = (preference: DietConfig['prefer'][number]) => input.diet.prefer.includes(preference)
  if (prefers('high-protein') && protein !== null && protein >= WEIGHTS.protein.atLeast) {
    score += WEIGHTS.protein.points
    reasons.push(`${Math.round(protein)} g protein`)
  }
  if (prefers('high-fiber') && fiber !== null && fiber >= WEIGHTS.fiber.atLeast) {
    score += WEIGHTS.fiber.points
    reasons.push(`${Math.round(fiber)} g fiber`)
  }
  if (prefers('low-sugar') && sugar !== null && sugar > WEIGHTS.sugar.over) {
    score += WEIGHTS.sugar.points
    reasons.push(`${Math.round(sugar)} g sugar`)
  }

  // True of most of a new library, so it is only worth saying when nothing else is.
  if (reasons.length === 0) reasons.push('Not cooked yet')

  return { recipe, protein: main ? proteinFamily(main.name) : null, score, reasons }
}

const lastUsedTime = (recipe: SuggestRecipe) => recipe.lastUsed?.on.getTime() ?? -Infinity

function compare(a: Scored, b: Scored): number {
  if (a.score !== b.score) return b.score - a.score
  const [usedA, usedB] = [lastUsedTime(a.recipe), lastUsedTime(b.recipe)]
  if (usedA !== usedB) return usedA < usedB ? -1 : 1
  return a.recipe.title.localeCompare(b.recipe.title)
}

export function suggestRecipes(input: SuggestInput): {
  suggestions: Suggestion[]
  hidden: HiddenRecipe[]
} {
  const hidden: HiddenRecipe[] = []
  const remaining: Scored[] = []
  const taken = new Map<string, number>()
  const take = (protein: string | null) => {
    if (protein !== null) taken.set(protein, (taken.get(protein) ?? 0) + 1)
  }

  for (const recipe of input.recipes) {
    const scored = scoreRecipe(recipe, input)
    if (input.pickedIds.has(recipe.id)) {
      // What the cook already chose counts towards the spread too.
      take(scored.protein)
      continue
    }
    const problem = dietProblem(recipe, input.diet)
    if (problem !== null) hidden.push({ id: recipe.id, title: recipe.title, reason: problem })
    else remaining.push(scored)
  }

  const suggestions: Suggestion[] = []
  while (suggestions.length < input.limit && remaining.length > 0) {
    // One at a time, because each pick changes what the rest are worth.
    const ranked = remaining
      .map((scored) => ({
        ...scored,
        score:
          scored.score +
          (scored.protein === null ? 0 : (taken.get(scored.protein) ?? 0) * WEIGHTS.repeatProtein),
      }))
      .sort(compare)
    const [best] = ranked
    remaining.splice(remaining.findIndex((scored) => scored.recipe === best.recipe), 1)
    take(best.protein)
    suggestions.push({
      id: best.recipe.id,
      title: best.recipe.title,
      score: Math.round(best.score * 10) / 10,
      reasons: best.reasons,
    })
  }

  hidden.sort((a, b) => a.title.localeCompare(b.title))
  return { suggestions, hidden }
}
