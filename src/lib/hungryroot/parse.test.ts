import { describe, expect, it } from 'vitest'
import cart from './__fixtures__/cart.json'
import { importPayloadSchema, parseCart } from './parse'

describe('parseCart', () => {
  it('treats every bundle with a pairing as a recipe at quantity 1', () => {
    const items = parseCart(cart)
    const recipes = items.filter((i) => i.kind === 'recipe')
    expect(recipes).toHaveLength(7)
    expect(recipes.every((r) => r.quantity === 1)).toBe(true)
    expect(recipes.map((r) => r.name)).toContain(
      'Creamy Mushroom + Greens Fusilli',
    )
  })

  it('splits loose order_details into meals and groceries by is_meal', () => {
    const items = parseCart(cart)
    expect(items.filter((i) => i.kind === 'meal').map((i) => i.name)).toEqual([
      'Chicken Tikka Masala',
    ])
    expect(
      items
        .filter((i) => i.kind === 'grocery')
        .map((i) => i.name)
        .sort(),
    ).toEqual(['Blueberries', 'Sourdough Loaf'])
  })

  it('takes quantity from order_details, not the product catalogue', () => {
    const items = parseCart(cart)
    expect(items.find((i) => i.name === 'Blueberries')?.quantity).toBe(2)
  })

  it('returns an empty list for a cart with no bundles', () => {
    expect(parseCart({ bundles: [], products: [] })).toEqual([])
  })

  it('ignores an order_detail whose product id is not in the catalogue', () => {
    const orphan = {
      bundles: [
        { pairing: null, order_details: [{ product_id: 'nope', quantity: 1 }] },
      ],
      products: [],
    }
    expect(parseCart(orphan)).toEqual([])
  })
})

describe('importPayloadSchema', () => {
  it('accepts a bookmarklet export', () => {
    const parsed = importPayloadSchema.safeParse({
      version: 1,
      route: 'api',
      exportedAt: '2026-11-25T10:00:00.000Z',
      items: [{ name: 'Sunday Ragù', quantity: 1, kind: 'recipe' }],
    })
    expect(parsed.success).toBe(true)
  })

  // Review Focus 2: valid JSON that is not an export must be rejected, not
  // partly saved.
  it.each([
    {},
    [],
    { version: 1 },
    { version: 1, route: 'carrier-pigeon', exportedAt: 'x', items: [] },
    {
      version: 1,
      route: 'api',
      exportedAt: 'x',
      items: [{ name: 'x', quantity: 1, kind: 'dessert' }],
    },
    {
      version: 1,
      route: 'api',
      exportedAt: 'x',
      items: [{ quantity: 1, kind: 'recipe' }],
    },
  ])('rejects %j', (bad) => {
    expect(importPayloadSchema.safeParse(bad).success).toBe(false)
  })

  it('rejects an item with a blank name', () => {
    expect(
      importPayloadSchema.safeParse({
        version: 1,
        route: 'api',
        exportedAt: 'x',
        items: [{ name: '   ', quantity: 1, kind: 'recipe' }],
      }).success,
    ).toBe(false)
  })
})
