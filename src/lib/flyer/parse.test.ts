import { describe, it, expect } from 'vitest'
import fixture from './__fixtures__/market-basket.json'
import { FlyerFormatError, parseFlyer } from './parse'

const product = (patch: object = {}) => ({
  id: 1, name: 'Asparagus', description: '', deal_pricing: '2.99 lb.', deal_text: '$1 lb.',
  departments: [{ name: 'Produce' }], ...patch,
})
const flyer = (patch: object = {}) => ({
  dates: { start_date: 'December 13, 2026', end_date: 'December 26, 2026' },
  title: 'Weekly Flyer', products: [product()], ...patch,
})

describe('parseFlyer', () => {
  it('reads the real flyer', () => {
    const parsed = parseFlyer(fixture)
    expect(parsed.startsOn.toISOString()).toBe('2026-12-13T00:00:00.000Z')
    expect(parsed.endsOn.toISOString()).toBe('2026-12-26T00:00:00.000Z')
    expect(parsed.skipped).toBe(0)
    // One product is listed twice under the same id.
    expect(parsed.items).toHaveLength(fixture.products.length - 1)

    const salmon = parsed.items.find((i) => i.name.includes('Norwegian Salmon'))!
    expect(salmon).toMatchObject({
      department: 'Seafood', priceText: '8.99 lb.',
      price: { unit: 'pound', salePrice: 8.99, regularPrice: 11.99, percentOff: 25 },
      url: expect.stringMatching(/^https:\/\/www\.shopmarketbasket\.com\/product\/.+/),
    })
    // Decoded, so nothing downstream sees an entity.
    expect(JSON.stringify(parsed.items)).not.toContain('&amp;')
    // The one with nothing printed is kept, without a price.
    expect(parsed.items.find((i) => i.priceText === '')?.price).toBeNull()
  })

  it('keeps only web addresses as links, and the product either way', () => {
    const links = ['https://store.test/a', 'javascript:alert(1)', 'https://', 7, undefined]
    const parsed = parseFlyer(flyer({ products: links.map((link, id) => product({ id, link })) }))
    expect(parsed.items.map((item) => item.url)).toEqual(['https://store.test/a', null, null, null, null])
  })

  it('skips and counts a product it cannot read', () => {
    const parsed = parseFlyer(
      flyer({ products: [product(), { id: 2 }, null, product({ id: 3, name: ' ' }), product({ id: 4, deal_pricing: 5 })] }),
    )
    expect(parsed.items.map((i) => i.externalId)).toEqual(['1'])
    expect(parsed.skipped).toBe(4)
  })

  it.each([
    ['no products', flyer({ products: [] })],
    ['only unreadable products', flyer({ products: [{ nope: true }] })],
    ['bad dates', flyer({ dates: { start_date: 'soon', end_date: 'later' } })],
    ['an impossible date', flyer({ dates: { start_date: 'February 30, 2026', end_date: 'March 9, 2026' } })],
    ['dates the wrong way round', flyer({ dates: { start_date: 'December 26, 2026', end_date: 'December 13, 2026' } })],
    ['something else entirely', { hello: 'world' }],
    ['nothing', null],
  ])('rejects %s', (_name, payload) => {
    expect(() => parseFlyer(payload)).toThrow(FlyerFormatError)
  })
})
