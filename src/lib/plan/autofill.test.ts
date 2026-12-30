import { describe, expect, it } from 'vitest'
import { mealIsOver, pickPortions, pickSides, type DayMeal, type Side } from './autofill'
import { NO_MACROS, type Macros } from './macros'

const day = (n: number) => new Date(Date.UTC(2027, 0, n))
// Shared by the tests below.
const goals: Macros = { kcal: 2000, protein: 150, carbs: 250, fat: 65, fiber: 30 }
const rice: Side = { id: 'rice', meals: ['lunch', 'dinner'], macros: { kcal: 205, protein: 4, carbs: 45, fat: 0.5, fiber: 0.6 } }
const oil: Side = { id: 'oil', meals: ['lunch', 'dinner'], macros: { kcal: 240, protein: 0, carbs: 0, fat: 28, fiber: 0 } }
const at = (meal: DayMeal['meal'], macros: Macros | null, isOpen = macros !== null): DayMeal => ({ meal, macros, open: isOpen })
const lean: Macros = { kcal: 500, protein: 60, carbs: 40, fat: 27, fiber: 14 }
const only = (dinner: Macros) => [at('breakfast', null), at('lunch', null), at('dinner', dinner)]

describe('pickSides', () => {
  it('adds what is short and not what is not', () => {
    expect(pickSides(only(lean), goals, [oil, rice])).toEqual([{ id: 'rice', meal: 'dinner' }])
  })

  it('does not make up for a meal nobody has planned', () => {
    const enough: Macros = { kcal: 900, protein: 70, carbs: 112, fat: 29, fiber: 14 }
    expect(pickSides(only(enough), goals, [rice])).toEqual([])
    const full = [at('breakfast', lean), at('lunch', lean), at('dinner', enough)]
    expect(pickSides(full, goals, [rice])).toEqual([{ id: 'rice', meal: 'lunch' }])
  })

  it('only goes where it is allowed to', () => {
    const oats = { ...rice, id: 'oats', meals: ['breakfast' as const] }
    expect(pickSides(only(lean), goals, [oats])).toEqual([])
    expect(pickSides([at('breakfast', lean), at('dinner', lean)], goals, [oats])).toEqual([{ id: 'oats', meal: 'breakfast' }])
    expect(pickSides(only(lean), goals, [{ ...rice, meals: [] }])).toEqual([])
  })

  it('stops at three to a meal, and skips what has no calories entered', () => {
    const many = ['1', '2', '3', '4', '5'].map((id) => ({ ...rice, id, macros: { ...rice.macros, kcal: 50, carbs: 10 } }))
    expect(pickSides(only(lean), goals, many)).toHaveLength(3)
    expect(pickSides(only(lean), goals, [{ ...rice, macros: { ...NO_MACROS, carbs: 45 } }])).toEqual([])
  })
})

describe('pickSides choosing between snacks', () => {
  const nuts = { id: 'nuts', meals: ['snack' as const], macros: { ...rice.macros } }
  const day = [at('dinner', { ...lean, kcal: 200, carbs: 0 }), at('snack', null, true)]
  const first = (sides: Parameters<typeof pickSides>[2]) => pickSides(day, goals, sides)[0]?.id

  it('puts one on sale ahead of one a little better', () => {
    const better = { ...nuts, id: 'better', macros: { ...rice.macros, carbs: 48 } }
    expect(first([better, nuts])).toBe('better')
    expect(first([better, { ...nuts, onSale: true }])).toBe('nuts')
    const poor = { ...nuts, onSale: true, macros: { ...NO_MACROS, kcal: 60, carbs: 10 } }
    expect(first([better, poor])).toBe('better')
  })

  it('moves on from what the week already has', () => {
    const other = { ...nuts, id: 'other', macros: { ...rice.macros, carbs: 42 } }
    expect(first([nuts, other])).toBe('nuts')
    expect(first([{ ...nuts, used: 1 }, other])).toBe('other')
  })
})

describe('pickPortions', () => {
  const dish = { kcal: 500, protein: 40, carbs: 40, fat: 18, fiber: 6 }
  const person = (slot: string, own: Partial<typeof goals>) => ({
    goals: { ...NO_MACROS, ...own },
    meals: [at('dinner', dish)],
    dishes: [{ slot, dish: 'a', meal: 'dinner' as const, macros: dish }],
    sides: [],
  })

  it('gives more to who needs it, in whole servings between them', () => {
    const big = person('v', { kcal: 2400, protein: 180 })
    const small = person('e', { kcal: 1200, protein: 90 })
    const [v, e] = [...pickPortions([big, small]).values()]
    expect(v).toBeGreaterThan(e)
    expect((v + e) % 1).toBe(0)
    const middling = (slot: string) => person(slot, { kcal: 1700, protein: 130 })
    expect([...pickPortions([middling('v'), middling('e')])]).toEqual([['v', 1.5], ['e', 1.5]])
    // On their own, part of a serving would be left in the pan.
    expect(pickPortions([middling('v')]).get('v')! % 1).toBe(0)
  })

  it('splits one batch unevenly, in quarters, for any number of people', () => {
    const more = person('v', { kcal: 1390 })
    const less = person('e', { kcal: 830 })
    // Nothing extra to cook: one has what the other does not want.
    expect([...pickPortions([more, less])]).toEqual([['v', 1.25], ['e', 0.75]])
    const three = [...pickPortions([more, less, person('k', { kcal: 2200 })]).values()]
    expect(three[2]).toBeGreaterThan(three[0])
    expect(three.reduce((a, b) => a + b) % 1).toBe(0)
  })

  it('does not leave half the pan over, even when less would suit both', () => {
    const light = (slot: string) => person(slot, { kcal: 850 })
    expect([...pickPortions([light('v'), light('e')]).values()].reduce((a, b) => a + b)).toBe(2)
  })

  it('works around a portion somebody chose', () => {
    const portions = pickPortions([person('v', { kcal: 1700 })], new Map([['a', 0.75]]))
    expect((portions.get('v')! + 0.75) % 1).toBe(0)
  })

  it('leaves room for something that fits better', () => {
    const carbs = person('v', { kcal: 2100, carbs: 300 })
    const side = { id: 'rice', meals: ['dinner' as const], macros: { ...NO_MACROS, kcal: 410, carbs: 90 } }
    expect(pickPortions([carbs]).get('v')).toBe(2)
    expect(pickPortions([{ ...carbs, sides: [side] }]).get('v')).toBe(1)
  })
})

it('knows which meals have passed', () => {
  expect(mealIsOver(day(3), 'dinner', day(4), 8)).toBe(true)
  expect(mealIsOver(day(4), 'lunch', day(4), 12)).toBe(false)
  expect(mealIsOver(day(4), 'lunch', day(4), 13)).toBe(true)
  expect(mealIsOver(day(5), 'breakfast', day(4), 23)).toBe(false)
})
