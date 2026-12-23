import { describe, it, expect } from 'vitest'
import { formatTimes, readScale, scaleQuantity, servingsQuery } from './scale'

describe('readScale', () => {
  it('scales from what the recipe is written for', () => {
    expect(readScale(4, '6')).toEqual({ base: 4, wanted: 6, factor: 1.5 })
    expect(readScale(null, '2')).toEqual({ base: 1, wanted: 2, factor: 2 })
  })

  it('makes it as written for anything it cannot use, and stays in range', () => {
    for (const raw of [undefined, '', 'abc', '-2', '1.5', ['2', '3']]) {
      expect(readScale(4, raw).factor).toBe(1)
    }
    expect(readScale(4, '0').wanted).toBe(1)
    expect(readScale(4, '9999').wanted).toBe(80)
  })

  it('writes itself back into an address', () => {
    expect(servingsQuery(readScale(4, '6'))).toBe('?servings=6')
    expect(servingsQuery(readScale(4, '4'))).toBe('')
  })
})

it('leaves an amount nobody gave alone', () => {
  expect(scaleQuantity(null, 2)).toBeNull()
  expect(formatTimes(5 / 3)).toBe('1.67')
  expect(formatTimes(2)).toBe('2')
})
