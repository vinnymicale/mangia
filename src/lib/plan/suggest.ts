import type { DietConfig } from '@/lib/config'
import { averageFit, goalFit, type GoalPerson } from './goals'
import { NO_MACROS, pickMacros, type Macros } from './macros'
import { leftOver, type Amount } from './packages'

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
  /**
   * For finishing a package the week's other recipes open: this much for a whole
   * one, and less for part of one. Fresh things only, as the rest keeps.
   */
  usesUp: { points: 30, cap: 45 },
  /** A perfect fit for everyone's goals. More than any sale, so goals lead. */
  goalFit: 60,
  /**
   * From here up, fitting the goals is worth saying. Low enough for a good
   * dish to reach before any quick adds are planned to share the load.
   */
  goalFitWorthSaying: 0.885,
  /**
   * When choosing a whole week by goals, what is on sale goes first. The points
   * outweigh chance, history and the fit it may give up put together. That is at
   * most `fitGivenUp` against the best fit there is, and it stops at `perProtein`
   * dishes of one protein, so a pork sale is not a week of pork.
   */
  saleFirst: { points: 100, fitGivenUp: 0.1, perProtein: 2 },
} as const

const DAY_MS = 86_400_000

export interface SuggestRecipe {
  id: string
  title: string
  tags: string[]
  /** In recipe order: the first meat is the main one. */
  ingredients: ({ id: string; name: string; category: string | null } & Partial<Amount>)[]
  /** Per serving. Null when it is not known per serving. */
  nutrition: Partial<Macros & { sugar: number | null }> | null
  lastUsed: { on: Date; how: 'cooked' | 'planned' } | null
}

export interface Sale {
  /** The store's product. Two ingredients can be the same thing on the shelf. */
  product: string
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
  /** What the cook swapped, oldest first. */
  swaps?: Swap[]
  /** Those with goals to choose for. With none, goals play no part. */
  people?: GoalPerson[]
  /** How many times over a picked recipe is being made, when not once. */
  pickedTimes?: Map<string, number>
  /** Points of the caller's own, added to a recipe's score. */
  adjust?: (id: string) => number
  /**
   * The suggestions are being taken as a set, not offered one by one, so each
   * should make up for those chosen before it.
   */
  asSet?: boolean
}

/** One suggestion turned down for another recipe. */
export interface Swap {
  from: string
  to: string
}

/** Something on sale in a suggestion, and what else could be cooked with it. */
export interface SaleAlternatives {
  product: string
  ingredient: string
  /** "$6.99, 13% off" */
  sale: string
  /** Best first. None are on the page already, but one swapped away can be. */
  recipeIds: string[]
}

export interface Suggestion {
  id: string
  /** The recipe first suggested in this place. Its own id unless swapped. */
  slot: string
  title: string
  score: number
  reasons: string[]
  /** Only the sales that some other recipe could use. */
  alternatives: SaleAlternatives[]
}

export interface HiddenRecipe {
  id: string
  title: string
  reason: string
}

const servingOf = (recipe: SuggestRecipe): Macros | null =>
  recipe.nutrition && pickMacros({ ...NO_MACROS, ...recipe.nutrition })

/** "Fits Vinny's goals: 54 g protein, 15 g fat", or null when it suits nobody. */
function goalReason(recipe: SuggestRecipe, people: GoalPerson[]): string | null {
  const serving = servingOf(recipe)
  if (serving === null) return null
  const suited = people.filter(
    (person) => (goalFit(serving, person) ?? 0) >= WEIGHTS.goalFitWorthSaying,
  )
  if (suited.length === 0) return null
  const names = suited.map((person) => `${person.name}'s`)
  const whose = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  const facts = (['protein', 'fat', 'fiber'] as const).flatMap((key) =>
    serving[key] === null ? [] : [`${Math.round(serving[key])} g ${key}`],
  )
  return `Fits ${whose} goals${facts.length > 0 ? `: ${facts.join(', ')}` : ''}`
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
  /** What it uses that is on sale, one entry per product. */
  onSale: Omit<SaleAlternatives, 'recipeIds'>[]
}

function scoreRecipe(recipe: SuggestRecipe, input: SuggestInput): Scored {
  const main = mainProtein(recipe)
  const reasons: string[] = []
  const products = new Map<string, Scored['onSale'][number]>()
  const addSale = (ingredient: string, sale: Sale) => {
    reasons.push(`${capitalize(ingredient)} ${sale.text}`)
    if (!products.has(sale.product)) {
      products.set(sale.product, { product: sale.product, ingredient, sale: sale.text })
    }
  }
  let score = 0

  const mainSale = main ? input.sales.get(main.id) : undefined
  if (main && mainSale) {
    score += WEIGHTS.mainProtein * saleStrength(mainSale)
    addSale(main.name, mainSale)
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
    addSale(ingredient.name, sale)
  }
  score += Math.min(WEIGHTS.otherIngredientsCap, others)

  const fits = goalReason(recipe, input.people ?? [])
  if (fits !== null) reasons.push(fits)

  const history = historyOf(recipe, input.on)
  score += history.points
  if (history.reason !== null) reasons.push(history.reason)

  const { protein = null, fiber = null, sugar = null } = recipe.nutrition ?? {}
  const prefers = (preference: DietConfig['prefer'][number]) => input.diet.prefer.includes(preference)
  if (prefers('high-protein') && protein !== null && protein >= WEIGHTS.protein.atLeast) {
    score += WEIGHTS.protein.points
    if (fits === null) reasons.push(`${Math.round(protein)} g protein`)
  }
  if (prefers('high-fiber') && fiber !== null && fiber >= WEIGHTS.fiber.atLeast) {
    score += WEIGHTS.fiber.points
    if (fits === null) reasons.push(`${Math.round(fiber)} g fiber`)
  }
  if (prefers('low-sugar') && sugar !== null && sugar > WEIGHTS.sugar.over) {
    score += WEIGHTS.sugar.points
    reasons.push(`${Math.round(sugar)} g sugar`)
  }

  // True of most of a new library, so it is only worth saying when nothing else is.
  if (reasons.length === 0) reasons.push(NOTHING_TO_SAY)

  return {
    recipe, protein: main ? proteinFamily(main.name) : null, score, reasons, onSale: [...products.values()],
  }
}

/** What the week's recipes ask for so far, by ingredient. */
type Bought = Map<string, { name: string; amounts: Amount[]; by: string }>

function buy(bought: Bought, recipe: SuggestRecipe, times: number, stapleIds: Set<string>) {
  for (const { id, name, quantity = null, unit = null } of recipe.ingredients) {
    if (stapleIds.has(id)) continue
    const entry = bought.get(id) ?? { name, amounts: [], by: recipe.title }
    entry.amounts.push({ quantity: quantity === null ? null : quantity * times, unit })
    bought.set(id, entry)
  }
}

/** Points for what a recipe would finish that would otherwise be left over. */
function usesUp(recipe: SuggestRecipe, bought: Bought): { points: number; reasons: string[] } {
  const found = [...new Set(recipe.ingredients.map((ingredient) => ingredient.id))]
    .flatMap((id) => {
      const entry = bought.get(id)
      const left = entry && leftOver(entry.name, entry.amounts)
      if (!entry || !left) return []
      const more = recipe.ingredients
        .filter((ingredient) => ingredient.id === id)
        .map(({ quantity = null, unit = null }) => ({ quantity, unit }))
      const saved = left - (leftOver(entry.name, [...entry.amounts, ...more]) ?? 0)
      return saved > 0 ? [{ ...entry, saved }] : []
    })
    .sort((a, b) => b.saved - a.saved)
  return {
    points: Math.min(
      WEIGHTS.usesUp.cap,
      found.reduce((sum, { saved }) => sum + saved * WEIGHTS.usesUp.points, 0),
    ),
    // Two is enough to make the point.
    reasons: found.slice(0, 2).map(({ name, by }) => `Uses up the ${name} from ${by}`),
  }
}

const NOTHING_TO_SAY = 'Not cooked yet'

const lastUsedTime = (recipe: SuggestRecipe) => recipe.lastUsed?.on.getTime() ?? -Infinity

function compare(a: Scored, b: Scored): number {
  if (a.score !== b.score) return b.score - a.score
  const [usedA, usedB] = [lastUsedTime(a.recipe), lastUsedTime(b.recipe)]
  if (usedA !== usedB) return usedA < usedB ? -1 : 1
  return a.recipe.title.localeCompare(b.recipe.title)
}

/**
 * Where the swaps ended up. Swapping A for B and then B for C leaves C in A's
 * place with both turned down; swapping back to A undoes it.
 */
function replaySwaps(swaps: Swap[]): { shownIn: Map<string, string>; turnedDown: Set<string> } {
  const shownIn = new Map<string, string>()
  const turnedDown = new Set<string>()
  for (const { from, to } of swaps) {
    const slot = [...shownIn].find(([, shown]) => shown === from)?.[0] ?? from
    turnedDown.add(from)
    turnedDown.delete(to)
    shownIn.set(slot, to)
  }
  return { shownIn, turnedDown }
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
  const people = input.people ?? []
  // One serving of each thing already chosen, which the next should balance.
  const basket: Macros[] = []
  const bought: Bought = new Map()
  const goalPoints = ({ recipe }: Scored) => {
    const serving = people.length === 0 ? null : servingOf(recipe)
    return serving === null ? 0 : (averageFit(serving, people, basket) ?? 0) * WEIGHTS.goalFit
  }

  for (const recipe of input.recipes) {
    const scored = scoreRecipe(recipe, input)
    scored.score += input.adjust?.(recipe.id) ?? 0
    if (input.pickedIds.has(recipe.id)) {
      // What the cook already chose counts towards the spread too.
      take(scored.protein)
      const serving = servingOf(recipe)
      const times = input.pickedTimes?.get(recipe.id) ?? 1
      buy(bought, recipe, times, input.stapleIds)
      if (serving !== null) for (let i = 0; i < times; i++) basket.push(serving)
      continue
    }
    const problem = dietProblem(recipe, input.diet)
    if (problem !== null) hidden.push({ id: recipe.id, title: recipe.title, reason: problem })
    else remaining.push(scored)
  }

  const { shownIn, turnedDown } = replaySwaps(input.swaps ?? [])
  const eligible = new Map(remaining.map((scored) => [scored.recipe.id, scored]))
  // A turned-down recipe stays in the ranking only to hold its place for the
  // one shown instead, which then must not be suggested a second time.
  const replacements = new Set<string>()
  for (const [slot, shown] of shownIn) {
    if (slot !== shown && eligible.has(slot) && eligible.has(shown)) replacements.add(shown)
  }
  const ranking = remaining.filter(({ recipe: { id } }) => {
    if (replacements.has(id)) return false
    return !turnedDown.has(id) || replacements.has(shownIn.get(id) ?? '')
  })

  const chosen: { slot: string; score: number; shown: Scored }[] = []
  while (chosen.length < input.limit && ranking.length > 0) {
    // One at a time, because each pick changes what the rest are worth.
    const fits = new Map(ranking.map((scored) => [scored, goalPoints(scored)]))
    const closeEnough = Math.max(...fits.values()) - WEIGHTS.saleFirst.fitGivenUp * WEIGHTS.goalFit
    const saleFirst = (scored: Scored) =>
      input.asSet &&
      people.length > 0 &&
      scored.onSale.length > 0 &&
      fits.get(scored)! >= closeEnough &&
      (scored.protein === null || (taken.get(scored.protein) ?? 0) < WEIGHTS.saleFirst.perProtein)
    const ranked = ranking
      .map((scored) => ({
        ...scored,
        score:
          scored.score +
          fits.get(scored)! +
          usesUp(scored.recipe, bought).points +
          (saleFirst(scored) ? WEIGHTS.saleFirst.points : 0) +
          (scored.protein === null ? 0 : (taken.get(scored.protein) ?? 0) * WEIGHTS.repeatProtein),
      }))
      .sort(compare)
    const [best] = ranked
    ranking.splice(ranking.findIndex((scored) => scored.recipe === best.recipe), 1)
    const slot = best.recipe.id
    const replacement = shownIn.get(slot)
    const shown =
      replacement !== undefined && replacements.has(replacement) ? eligible.get(replacement)! : best
    take(shown.protein)
    const { points, reasons } = usesUp(shown.recipe, bought)
    if (input.asSet) buy(bought, shown.recipe, 1, input.stapleIds)
    const serving = input.asSet ? servingOf(shown.recipe) : null
    if (serving !== null) basket.push(serving)
    chosen.push({
      slot,
      score: shown === best ? best.score : shown.score + goalPoints(shown) + points,
      shown: { ...shown, reasons: [...reasons, ...shown.reasons.filter((reason) => reason !== NOTHING_TO_SAY)] },
    })
    if (chosen.at(-1)!.shown.reasons.length === 0) chosen.at(-1)!.shown.reasons.push(NOTHING_TO_SAY)
  }

  const onPage = new Set(chosen.map(({ shown }) => shown.recipe.id))
  const others = remaining
    .filter((scored) => !onPage.has(scored.recipe.id))
    .map((scored) => ({
      ...scored,
      score: scored.score + goalPoints(scored) + usesUp(scored.recipe, bought).points,
    }))
    .sort(compare)
  const suggestions = chosen.map(({ slot, score, shown }): Suggestion => ({
    id: shown.recipe.id,
    slot,
    title: shown.recipe.title,
    score: Math.round(score * 10) / 10,
    reasons: shown.reasons,
    alternatives: shown.onSale
      .map((item) => ({
        ...item,
        recipeIds: others
          .filter((other) => other.onSale.some((sale) => sale.product === item.product))
          .map((other) => other.recipe.id),
      }))
      .filter((item) => item.recipeIds.length > 0),
  }))

  hidden.sort((a, b) => a.title.localeCompare(b.title))
  return { suggestions, hidden }
}
