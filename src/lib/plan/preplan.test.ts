import { describe, expect, it } from 'vitest'
import { routineOf } from './preplan'

describe('routineOf', () => {
  const row = (cells: Record<string, number[]>) => ({
    itemId: null, quickAddId: 'shake', recipeId: null, name: 'Shake', meal: 'breakfast' as const, cells,
  })
  const cellsOf = (...args: Parameters<typeof routineOf>) => routineOf(...args)[0].cells

  it('keeps quick adds only', () => {
    expect(routineOf([{ ...row({}), quickAddId: null }], [], 0)).toEqual([])
  })

  it('does not take days gone by for a change of habit', () => {
    expect(cellsOf([row({ v: [3, 4, 5, 6], e: [5] })], [], 3)).toEqual({ v: [0, 1, 2, 3, 4, 5, 6], e: [5] })
    const before = [{ quickAddId: 'shake', meal: 'breakfast' as const, cells: { v: [0, 3] } }]
    expect(cellsOf([row({ v: [3, 4, 5, 6] })], before, 3)).toEqual({ v: [0, 3, 4, 5, 6] })
  })
})
