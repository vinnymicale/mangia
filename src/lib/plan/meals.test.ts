import { describe, expect, it } from 'vitest'
import { fewestRecipes, shareOut, splitRecipes, type MealCell } from './meals'

const row = (meal: MealCell['meal'], days = [0, 1, 2, 3, 4, 5, 6]) => days.map((day): MealCell => ({ day, meal }))
const dishes = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ itemId: `${i}`, servings: 2, scales: true }))
const both = [...row('lunch'), ...row('dinner')]

describe('shareOut', () => {
  it('gives each meal its own dish when there are enough', () => {
    const placed = shareOut(dishes(14), both)
    expect(new Set(placed.map(({ itemId }) => itemId)).size).toBe(14)
    expect(new Set(placed.map(({ cell }) => cell)).size).toBe(14)
  })

  it('fills every meal from any number of recipes down to the fewest', () => {
    for (const cells of [both, row('dinner'), [...row('lunch', [0, 1, 2, 3, 4]), ...row('dinner', [0, 1, 2, 3, 6])]]) {
      const fewest = fewestRecipes(cells)
      expect(fewest).toBeLessThan(cells.length)
      for (let count = fewest; count <= cells.length; count += 1) {
        const placed = shareOut(dishes(count), cells)
        expect(placed).toHaveLength(cells.length)
        const days = new Map<string, number[]>()
        for (const { itemId, cell } of placed) days.set(itemId, [...(days.get(itemId) ?? []), cells[cell].day])
        expect(days.size).toBe(count)
        for (const eaten of days.values()) {
          // Never twice in a day, nor more than three days after it was cooked.
          expect(new Set(eaten).size).toBe(eaten.length)
          expect(Math.max(...eaten) - Math.min(...eaten)).toBeLessThanOrEqual(3)
          expect(eaten.length).toBeLessThanOrEqual(3)
        }
      }
    }
  })

  it('has leftovers for lunch first, and of what makes the most', () => {
    const cells = [...row('lunch', [1]), ...row('dinner', [0, 1])]
    const some = [...dishes(1), { itemId: 'big', servings: 6, scales: true }]
    const big = shareOut(some, cells).filter(({ itemId }) => itemId === 'big')
    expect(big.map(({ cell }) => cells[cell])).toEqual([{ day: 1, meal: 'lunch' }, { day: 0, meal: 'dinner' }])
  })

  it('leaves out what there is nothing for', () => {
    const cells = row('dinner', [0, 6])
    expect(fewestRecipes(cells)).toBe(2)
    expect(shareOut(dishes(1), cells)).toHaveLength(1)
    expect(shareOut([], cells)).toEqual([])
  })
})

it('gives breakfasts their share of the recipes', () => {
  expect(splitRecipes(both, 10)).toEqual({ breakfast: 0, other: 10 })
  expect(splitRecipes([...row('breakfast'), ...row('dinner')], 14)).toEqual({ breakfast: 7, other: 7 })
  expect(splitRecipes(row('breakfast'), 3)).toEqual({ breakfast: 3, other: 0 })
})
