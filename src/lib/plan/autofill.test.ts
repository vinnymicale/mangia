import { describe, expect, it } from 'vitest'
import { mealIsOver, pickSides, placeDishes, type DayMeal, type OpenMeal, type Side } from './autofill'
import { NO_MACROS, type Macros } from './macros'

const day = (n: number) => new Date(Date.UTC(2027, 0, n))
const open = (n: number, meal: OpenMeal['meal'], lanes: OpenMeal['lanes'] = ['a', 'b']): OpenMeal => ({
  date: day(n), meal, lanes,
})
const dish = (itemId: string, servings: number | null = 2, breakfast = false) => ({ itemId, servings, breakfast })
const show = (dishes: ReturnType<typeof dish>[], cells: OpenMeal[]) =>
  placeDishes(dishes, cells).map((p) => `${p.itemId} ${p.date.getUTCDate()} ${p.meal} ${p.memberId}`)

describe('placeDishes', () => {
  it('fills dinners first, then lunches, and leaves out what does not fit', () => {
    const cells = [open(4, 'lunch'), open(4, 'dinner'), open(5, 'dinner')]
    expect(show([dish('x'), dish('y'), dish('z'), dish('w')], cells)).toEqual([
      'x 4 dinner a', 'x 4 dinner b', 'y 5 dinner a', 'y 5 dinner b', 'z 4 lunch a', 'z 4 lunch b',
    ])
  })

  it('uses a meal only some have free last', () => {
    expect(show([dish('x')], [open(4, 'dinner', ['b']), open(5, 'dinner')])).toEqual(['x 5 dinner a', 'x 5 dinner b'])
    expect(show([dish('x')], [open(4, 'dinner', ['b']), open(5, 'dinner', [])])).toEqual(['x 4 dinner b'])
  })

  it('plans leftovers for the days soon after, never before', () => {
    const cells = [open(4, 'lunch'), open(4, 'dinner'), open(5, 'lunch'), open(5, 'dinner')]
    expect(show([dish('small'), dish('big', 4)], cells)).toEqual([
      'big 4 dinner a', 'big 4 dinner b', 'small 5 dinner a', 'small 5 dinner b', 'big 5 lunch a', 'big 5 lunch b',
    ])
    expect(show([dish('big', 4)], [open(4, 'dinner'), open(9, 'dinner')])).toHaveLength(2)
  })

  it('keeps breakfast for breakfast dishes, and takes no serving count as one meal', () => {
    const cells = [open(4, 'breakfast'), open(4, 'dinner'), open(5, 'dinner')]
    expect(show([dish('eggs', 2, true), dish('stew', null)], cells)).toEqual([
      'eggs 4 breakfast a', 'eggs 4 breakfast b', 'stew 4 dinner a', 'stew 4 dinner b',
    ])
  })
})

describe('pickSides', () => {
  const goals: Macros = { kcal: 2000, protein: 150, carbs: 250, fat: 65, fiber: 30 }
  const rice: Side = { id: 'rice', meals: ['lunch', 'dinner'], macros: { kcal: 205, protein: 4, carbs: 45, fat: 0.5, fiber: 0.6 } }
  const oil: Side = { id: 'oil', meals: ['lunch', 'dinner'], macros: { kcal: 240, protein: 0, carbs: 0, fat: 28, fiber: 0 } }
  const at = (meal: DayMeal['meal'], macros: Macros | null, isOpen = macros !== null): DayMeal => ({ meal, macros, open: isOpen })
  const lean: Macros = { kcal: 500, protein: 60, carbs: 40, fat: 27, fiber: 14 }
  const only = (dinner: Macros) => [at('breakfast', null), at('lunch', null), at('dinner', dinner)]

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

it('knows which meals have passed', () => {
  expect(mealIsOver(day(3), 'dinner', day(4), 8)).toBe(true)
  expect(mealIsOver(day(4), 'lunch', day(4), 12)).toBe(false)
  expect(mealIsOver(day(4), 'lunch', day(4), 13)).toBe(true)
  expect(mealIsOver(day(5), 'breakfast', day(4), 23)).toBe(false)
})
