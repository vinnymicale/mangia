import { describe, it, expect } from 'vitest'
import fixture from './__fixtures__/stop-and-shop.json'
import { formatSale } from './flyer-shared'
import { FlyerFormatError } from './parse'
import { parseStopAndShop } from './stopAndShop'

const flyer = parseStopAndShop(fixture)
const named = (name: string) => flyer.items.filter((item) => item.name === name)
const sale = (name: string) => {
  const [item] = named(name)
  return formatSale({
    priceText: item.priceText,
    unit: item.price?.unit ?? null,
    salePrice: item.price?.salePrice ?? null,
    percentOff: item.price?.percentOff ?? null,
    terms: item.terms,
  })
}

describe('parseStopAndShop', () => {
  it('reads the dates as the store writes them', () => {
    expect(flyer.startsOn.toISOString()).toBe('2027-01-01T00:00:00.000Z')
    expect(flyer.endsOn.toISOString()).toBe('2027-01-07T00:00:00.000Z')
  })

  it.each([
    // Listed as 4.0, which is for two.
    ['Pringles', '$2.00'],
    ['Autumn Crisp Green Seedless Grapes', '$2.88/lb, 17% off, with digital coupon'],
    ['Stop & Shop Romaine Hearts', '$2.49, 38% off, with digital coupon'],
    ['Progresso Soup', '$1.50, 25% off, with digital coupon, when you buy 2'],
    // The free baguette needs two; the price does not.
    ["Nature's Promise Soup", '$4.50'],
    ['Cheez-It Crackers', 'Buy 1 get 1 free'],
    ['Stop & Shop Honey Ham', '$1 off/lb.'],
    ["Gorton's Fish Sticks or Fillets", '20% off'],
  ])('prices %s', (name, expected) => {
    expect(sale(name)).toBe(expected)
  })

  it('links each product to a search on the store’s site', () => {
    expect(named('Stop & Shop Romaine Hearts')[0].url).toBe(
      'https://stopandshop.com/product-search/Stop%20%26%20Shop%20Romaine%20Hearts',
    )
    const odd = parseStopAndShop({
      ...fixture,
      items: [{ ...fixture.items[0], name: '85% Lean Beef/Turkey?' }],
    })
    expect(odd.items[0].url).toBe('https://stopandshop.com/product-search/85%25%20Lean%20Beef%20Turkey%3F')
  })

  it('ranks an offer without a price by what it is worth', () => {
    expect(named('Cheez-It Crackers')[0].percentOff).toBe(50)
    expect(named("Blueberries, Driscoll's Strawberries or Raspberries")[0].percentOff).toBe(33)
  })

  it('leaves out banners and points offers', () => {
    expect(flyer.items.some((item) => /_|GO Points|Huggies/.test(item.name))).toBe(false)
    expect(flyer.skipped).toBe(0)
  })

  it('lists a product printed twice once, but keeps two that differ', () => {
    expect(named('Navel or Cara Cara Oranges')).toHaveLength(1)
    const spinach = named('Stop & Shop Spinach')
    expect(spinach.map((item) => item.price?.salePrice)).toEqual([1.5, 2.5])
    expect(new Set(spinach.map((item) => item.externalId)).size).toBe(2)
  })

  it('gives a product the same id when Flipp renumbers it', () => {
    const later = parseStopAndShop({
      ...fixture,
      items: fixture.items.map((item) => ({ ...item, id: item.id + 1000 })),
    })
    expect(later.items.map((item) => item.externalId)).toEqual(flyer.items.map((item) => item.externalId))
  })

  it('counts what it cannot read, and refuses what is not the flyer', () => {
    expect(parseStopAndShop({ ...fixture, items: [...fixture.items, null] }).skipped).toBe(1)
    expect(() => parseStopAndShop({ dates: {} })).toThrow(FlyerFormatError)
    expect(() => parseStopAndShop({ ...fixture, items: [] })).toThrow(FlyerFormatError)
  })
})
