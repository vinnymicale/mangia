import { describe, expect, it } from 'vitest'
import { formatMacros, sumLane } from './macros'

const shake = { kcal: 160, protein: 30, carbs: 4, fat: 3, fiber: 1 }

describe('sumLane', () => {
  it('adds up every entry, the same one twice included', () => {
    const entry = { name: 'Shake', macros: shake, gap: null }
    expect(sumLane([entry, entry])).toEqual({
      totals: { kcal: 320, protein: 60, carbs: 8, fat: 6, fiber: 2 },
      gaps: [],
    })
  })

  it('names what it leaves out, once', () => {
    const pizza = { name: 'Pizza', macros: null, gap: 'no recipe' }
    const { totals, gaps } = sumLane([{ name: 'Shake', macros: shake, gap: null }, pizza, pizza])
    expect(totals).toEqual(shake)
    expect(gaps).toEqual([{ name: 'Pizza', reason: 'no recipe' }])
  })

  it('has no totals, rather than zeros, when nothing counts', () => {
    expect(sumLane([{ name: 'Pizza', macros: null, gap: 'no recipe' }]).totals).toBeNull()
  })
})

it('formats what is known', () => {
  expect(formatMacros({ kcal: 1240.4, protein: 82, carbs: null, fat: 0, fiber: 6 })).toBe(
    '1,240 kcal · 82 g protein · 0 g fat · 6 g fiber',
  )
})
