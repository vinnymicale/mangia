import { describe, it, expect } from 'vitest'
import { dietProblem, suggestRecipes, type Sale, type SuggestInput, type SuggestRecipe } from './suggest'

const ON = new Date('2026-12-21T00:00:00Z')
const daysAgo = (days: number) => new Date(ON.getTime() - days * 86_400_000)

const MEAT = 'Meat & Seafood'
function recipe(title: string, ingredients: string[], patch: Partial<SuggestRecipe> = {}): SuggestRecipe {
  return {
    id: title, title, tags: ['gluten-free', 'dairy-free'], nutrition: null, lastUsed: null,
    ingredients: ingredients.map((name) => ({
      id: name, name, category: /chicken|salmon|steak|pork|beef/.test(name) ? MEAT : null,
    })),
    ...patch,
  }
}
function run(recipes: SuggestRecipe[], patch: Partial<SuggestInput> = {}) {
  return suggestRecipes({
    recipes, sales: new Map(), stapleIds: new Set(), pickedIds: new Set(),
    diet: { required: [], avoid: [], prefer: [] }, on: ON, limit: 20, ...patch,
  })
}
let products = 0
const sale = (percentOff: number | null): Sale => ({ product: `p${products++}`, percentOff, text: '$1.00' })
const titles = (result: ReturnType<typeof run>) => result.suggestions.map((s) => s.title)
const scoreOf = (r: SuggestRecipe, patch: Partial<SuggestInput> = {}) => run([r], patch).suggestions[0].score

describe('sales', () => {
  it('puts recipes whose main protein is on sale first, and says why', () => {
    const result = run(
      [recipe('A salmon', ['salmon fillets']), recipe('Z chicken', ['chicken breast'])],
      { sales: new Map([['chicken breast', { product: 'p', percentOff: 25, text: '$2.99/lb, 25% off' }]]) },
    )
    expect(titles(result)).toEqual(['Z chicken', 'A salmon'])
    expect(result.suggestions[0].reasons).toContain('Chicken breast $2.99/lb, 25% off')
  })

  it.each([[25, 20], [50, 40], [75, 40], [null, 8]])('scores a protein at %s%% off as %s', (off, points) => {
    expect(scoreOf(recipe('x', ['chicken breast']), { sales: new Map([['chicken breast', sale(off)]]) })).toBe(points)
  })

  it('caps everything else', () => {
    const names = ['kale', 'lime', 'corn', 'rice', 'dill']
    const sales = new Map(names.map((n) => [n, sale(50)]))
    expect(scoreOf(recipe('x', names.slice(0, 1)), { sales })).toBe(8)
    expect(scoreOf(recipe('x', names), { sales })).toBe(24)
  })

  it('ignores staples and counts a repeated ingredient once', () => {
    const sales = new Map([['olive oil', sale(50)], ['lime', sale(50)]])
    expect(scoreOf(recipe('x', ['olive oil', 'lime', 'lime']), { sales, stapleIds: new Set(['olive oil']) })).toBe(8)
  })

  it('takes beans as the protein when there is no meat, but not green beans', () => {
    const sales = new Map([['canned black beans', sale(50)], ['green beans', sale(50)]])
    expect(scoreOf(recipe('x', ['green beans', 'canned black beans']), { sales })).toBe(48)
  })
})

describe('diet', () => {
  const diet = { required: ['gluten-free', 'dairy-free'], avoid: ['coconut', 'egg'], prefer: [] }

  it('hides a recipe without a required tag, and says so', () => {
    const result = run([recipe('ok', ['kale']), recipe('cheesy', ['kale'], { tags: ['Gluten Free'] })], { diet })
    expect(titles(result)).toEqual(['ok'])
    expect(result.hidden).toEqual([{ id: 'cheesy', title: 'cheesy', reason: 'Not tagged dairy-free' }])
  })

  it('hides an avoided ingredient by whole word', () => {
    expect(dietProblem(recipe('x', ['coconut milk']), diet)).toBe('Contains coconut milk')
    expect(dietProblem(recipe('x', ['eggs']), diet)).toBe('Contains eggs')
    expect(dietProblem(recipe('x', ['eggplant']), diet)).toBeNull()
  })
})

describe('nutrition', () => {
  const rich = recipe('x', ['kale'], { nutrition: { protein: 35, fiber: 9, sugar: 20 } })

  it('scores only what is preferred', () => {
    expect(scoreOf(rich)).toBe(0)
    expect(scoreOf(rich, { diet: { required: [], avoid: [], prefer: ['high-protein', 'high-fiber'] } })).toBe(10)
    expect(scoreOf(rich, { diet: { required: [], avoid: [], prefer: ['low-sugar'] } })).toBe(-4)
  })

  it('skips what is missing', () => {
    const blank = recipe('x', ['kale'], { nutrition: { protein: null, fiber: null, sugar: null } })
    expect(scoreOf(blank, { diet: { required: [], avoid: [], prefer: ['high-protein', 'low-sugar'] } })).toBe(0)
  })
})

describe('history and spread', () => {
  it.each([[0, -25], [14, -25], [15, -10], [28, -10], [29, 0]])('used %s days ago scores %s', (days, points) => {
    expect(scoreOf(recipe('x', ['kale'], { lastUsed: { on: daysAgo(days), how: 'cooked' } }))).toBe(points)
  })

  it('works with no flyer at all', () => {
    const result = run([
      recipe('recent', ['kale'], { lastUsed: { on: daysAgo(3), how: 'planned' } }),
      recipe('old', ['kale'], { lastUsed: { on: daysAgo(36), how: 'cooked' } }),
    ])
    expect(titles(result)).toEqual(['old', 'recent'])
    expect(result.suggestions.map((s) => s.reasons)).toEqual([['Not cooked in 5 weeks'], ['Planned 3 days earlier']])
  })

  it('spreads the proteins, counting breasts and thighs as one', () => {
    const recipes = [
      recipe('c1', ['chicken breast']), recipe('c2', ['chicken thighs']), recipe('c3', ['chicken breast']),
      recipe('s1', ['salmon fillets']),
    ]
    const sales = new Map([['chicken breast', sale(12)], ['chicken thighs', sale(12)]])
    expect(titles(run(recipes, { sales }))).toEqual(['c1', 's1', 'c2', 'c3'])
  })

  it('counts what is already picked, and does not suggest it again', () => {
    const recipes = [recipe('c1', ['chicken breast']), recipe('c2', ['chicken breast']), recipe('s1', ['salmon fillets'])]
    expect(titles(run(recipes, { pickedIds: new Set(['c1']) }))).toEqual(['s1', 'c2'])
  })

  it('breaks ties by least recently used, then title', () => {
    const recipes = [
      recipe('b', ['kale']), recipe('a', ['kale']),
      recipe('used', ['kale'], { lastUsed: { on: daysAgo(90), how: 'cooked' } }),
    ]
    expect(titles(run(recipes))).toEqual(['a', 'b', 'used'])
    expect(titles(run(recipes, { limit: 1 }))).toEqual(['a'])
  })
})

describe('swaps', () => {
  const beef = { ...sale(13), product: 'beef' }
  const sales = new Map([['ground beef', beef], ['lean ground beef', beef]])
  const recipes = [
    recipe('beef tacos', ['ground beef']),
    recipe('chili', ['ground beef']),
    recipe('meatloaf', ['lean ground beef']),
    recipe('salad', ['kale']),
  ]
  const swapped = (pairs: [string, string][], patch: Partial<SuggestInput> = {}) =>
    run(recipes, { sales, limit: 2, swaps: pairs.map(([from, to]) => ({ from, to })), ...patch })
  const offered = (result: ReturnType<typeof run>, index = 0) =>
    result.suggestions[index].alternatives.map((item) => item.recipeIds)

  it('offers what else uses the same product, leaving out what is on the page', () => {
    const [first] = swapped([]).suggestions
    expect(first.title).toBe('beef tacos')
    expect(first.alternatives).toEqual([
      { product: 'beef', ingredient: 'ground beef', sale: '$1.00', recipeIds: ['chili', 'meatloaf'] },
    ])
  })

  it('offers nothing for a recipe with nothing on sale', () => {
    expect(run([recipe('a', ['kale']), recipe('b', ['kale'])], { limit: 1 }).suggestions[0].alternatives).toEqual([])
  })

  it('does not offer a recipe that is picked or ruled out', () => {
    const diet = { required: [], avoid: ['lean'], prefer: [] }
    expect(swapped([], { diet, pickedIds: new Set(['chili']), limit: 1 }).suggestions[0].alternatives).toEqual([])
  })

  it('puts the new recipe in the place of the old one, which can be swapped back', () => {
    const result = swapped([['beef tacos', 'meatloaf']])
    expect(titles(result)).toEqual(['meatloaf', 'salad'])
    expect(result.suggestions[0].slot).toBe('beef tacos')
    expect(offered(result)).toEqual([['beef tacos', 'chili']])
    expect(titles(swapped([['beef tacos', 'meatloaf'], ['meatloaf', 'beef tacos']]))).toEqual(['beef tacos', 'salad'])
  })

  it('keeps everything turned down off the page through a second swap', () => {
    const result = swapped([['beef tacos', 'meatloaf'], ['meatloaf', 'chili']], { limit: 4 })
    expect(titles(result)).toEqual(['chili', 'salad'])
  })

  it('does not bring the old one back once the new one is picked', () => {
    const result = swapped([['beef tacos', 'meatloaf']], { pickedIds: new Set(['meatloaf']), limit: 4 })
    expect(titles(result).sort()).toEqual(['chili', 'salad'])
  })

  it('ignores a swap for a recipe that does not exist', () => {
    expect(titles(swapped([['gone', 'also gone']]))).toEqual(['beef tacos', 'salad'])
  })
})

describe('goals', () => {
  const lean = recipe('Z lean', ['chicken breast'], {
    nutrition: { kcal: 553, protein: 54, carbs: 60, fat: 15, fiber: 11 },
  })
  const fatty = recipe('A fatty', ['salmon fillets'], {
    nutrition: { kcal: 902, protein: 49, carbs: 57, fat: 54, fiber: 12 },
  })
  const people = [{
    name: 'Vinny',
    goals: { kcal: 2400, protein: 180, carbs: 260, fat: 70, fiber: 33 },
    daily: { kcal: 240, protein: 48, carbs: 6, fat: 4, fiber: 0 },
  }]

  it('play no part when nobody has any', () => {
    expect(titles(run([lean, fatty]))).toEqual(['A fatty', 'Z lean'])
    expect(run([lean]).suggestions[0]).toMatchObject({ score: 0, reasons: ['Not cooked yet'] })
  })

  it('lead the ranking when somebody does, and say so', () => {
    const { suggestions } = run([lean, fatty], { people })
    expect(suggestions.map((s) => s.title)).toEqual(['Z lean', 'A fatty'])
    expect(suggestions[0].reasons).toEqual(["Fits Vinny's goals: 54 g protein, 15 g fat, 11 g fiber"])
    expect(suggestions[1].reasons).toEqual(['Not cooked yet'])
  })

  it('say so before a shake is planned too, but not for a fatty dish', () => {
    const none = { kcal: null, protein: null, carbs: null, fat: null, fiber: null }
    const rich = recipe('Rich', ['salmon fillets'], {
      nutrition: { kcal: 846, protein: 48, carbs: 83, fat: 36, fiber: 18 },
    })
    for (const daily of [none, people[0].daily]) {
      const { suggestions } = run([lean, rich], { people: [{ ...people[0], daily }] })
      expect(suggestions.map((s) => s.reasons[0].startsWith("Fits Vinny's goals"))).toEqual([true, false])
    }
  })

  describe('choosing a whole week', () => {
    const dish = (title: string, main: string, extra: string, nutrition = lean.nutrition) =>
      recipe(title, [main, extra], { nutrition })
    const sales = new Map([['kale', sale(5)]])
    // As much luck as there is, all of it for what is not on sale.
    const adjust = (id: string) => (id.startsWith('Full') ? 20 : 0)

    it('puts even a small sale ahead of full price when both fit', () => {
      const recipes = [dish('Full price', 'pork tenderloin', 'rice'), dish('Sale', 'chicken breast', 'kale')]
      expect(titles(run(recipes, { people, sales, adjust, asSet: true }))).toEqual(['Sale', 'Full price'])
      // Only for a week chosen by goals.
      expect(titles(run(recipes, { sales, adjust, asSet: true }))[0]).toBe('Full price')
      expect(titles(run(recipes, { people, sales, adjust }))[0]).toBe('Full price')
    })

    it('does not give up the goals for a sale', () => {
      const recipes = [dish('Full price', 'pork tenderloin', 'rice'), dish('Sale', 'salmon fillets', 'kale', fatty.nutrition)]
      expect(titles(run(recipes, { people, sales, adjust, asSet: true }))[0]).toBe('Full price')
    })

    it('stops at two of the same protein', () => {
      const recipes = [
        ...['A', 'B', 'C'].map((name) => dish(`Sale ${name}`, 'chicken breast', 'kale')),
        dish('Full price', 'pork tenderloin', 'rice'),
      ]
      expect(titles(run(recipes, { people, sales, adjust, asSet: true }))).toEqual([
        'Sale A', 'Sale B', 'Full price', 'Sale C',
      ])
    })
  })

  it('still make room for a big sale', () => {
    const close = recipe('B close', ['pork tenderloin'], { nutrition: { ...lean.nutrition, protein: 50 } })
    const sales = new Map([['pork tenderloin', sale(50)]])
    expect(titles(run([lean, close], { people, sales }))[0]).toBe('B close')
  })
})

describe('what would go to waste', () => {
  const needs = (title: string, name: string, quantity: number, unit: string | null = null) =>
    recipe(title, [], { ingredients: [{ id: name, name, category: null, quantity, unit }] })
  const picked = needs('Picked', 'green kale', 2, 'ounce')

  it('puts a recipe that finishes the bag first, and says so', () => {
    const result = run([picked, needs('A other', 'zucchini', 1), needs('Z kale', 'green kale', 5, 'ounce')], {
      pickedIds: new Set(['Picked']),
    })
    expect(titles(result)).toEqual(['Z kale', 'A other'])
    expect(result.suggestions[0].reasons).toEqual(['Uses up the green kale from Picked'])
    expect(result.suggestions[1].reasons).toEqual(['Not cooked yet'])
  })

  it('counts nothing for what keeps, is always there, or comes out no better', () => {
    const more = needs('More', 'green kale', 5, 'ounce')
    expect(run([picked, more], { pickedIds: new Set(['Picked']), stapleIds: new Set(['green kale']) }).suggestions[0].score).toBe(0)
    const whole = needs('Whole', 'yellow onion', 1)
    expect(run([needs('Picked', 'yellow onion', 0.5), whole], { pickedIds: new Set(['Picked']) }).suggestions[0].score).toBe(0)
  })

  it('builds a whole week that shares, one pick after another', () => {
    const recipes = [
      needs('A onion', 'yellow onion', 0.5), needs('B lemon', 'zucchini', 1), needs('C onion', 'yellow onion', 0.5),
    ]
    expect(titles(run(recipes, { asSet: true }))).toEqual(['A onion', 'C onion', 'B lemon'])
    // One by one, nothing is bought yet.
    expect(titles(run(recipes))).toEqual(['A onion', 'B lemon', 'C onion'])
  })
})
