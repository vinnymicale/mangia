import { describe, it, expect } from 'vitest'
import { parsePrice } from './price'

describe('parsePrice', () => {
  it.each([
    ['8.99 lb.', '$3 lb.', 'pound', 8.99, 11.99, 25],
    ['2 for $6', '$3.98', 'each', 3, 4.99, 40],
    ['99¢ lb.', '$1 lb.', 'pound', 0.99, 1.99, 50],
    ['2.69 lb.', '60¢ lb.', 'pound', 2.69, 3.29, 18],
    ['9.99 &amp; up', '', 'each', 9.99, null, null],
    ['3.99', 'up to 70¢', 'each', 3.99, null, null],
    ['8.99', '', 'each', 8.99, null, null],
    ['4.99 lb.', '', 'pound', 4.99, null, null],
  ])('reads %j saving %j', (price, savings, unit, salePrice, regularPrice, percentOff) => {
    expect(parsePrice(price, savings)).toEqual({ unit, salePrice, regularPrice, percentOff })
  })

  it('drops a discount that must be quoted for several units', () => {
    expect(parsePrice('99¢', '$2')).toEqual({
      unit: 'each', salePrice: 0.99, regularPrice: null, percentOff: null,
    })
  })

  it('believes a deep discount by the pound', () => {
    expect(parsePrice('1.99 lb.', '$4 lb.')?.percentOff).toBe(67)
  })

  it.each(['', null, 'See store', '0 for $5'])('leaves %j unread', (price) => {
    expect(parsePrice(price, '$1')).toBeNull()
  })
})
