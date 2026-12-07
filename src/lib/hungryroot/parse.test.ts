import { describe, expect, it } from 'vitest'
import cart from './__fixtures__/cart.json'
import cartReal from './__fixtures__/cart-real.json'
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

/**
 * A real cart from api.hungryroot.com/api/v2/customers/self/cart/, captured
 * 2026-12-07, with personal data and account ids removed and only the fields
 * the parser could use kept. It differs from the synthetic cart.json in two
 * ways that matter: recipe servings live on `pairing.servings`, and
 * order_details reference products as `product`, not `product_id`.
 */
describe('parseCart against a real cart', () => {
  it('reads servings off pairing.servings for every recipe bundle', () => {
    const recipes = parseCart(cartReal).filter((i) => i.kind === 'recipe')
    expect(recipes).toHaveLength(7)
    expect(recipes.every((r) => r.quantity === 1 && r.servings === 2)).toBe(true)
    expect(recipes.map((r) => r.name)).toContain('Vegan Cheese Quesadillas')
  })

  it('finds loose meals through order_details[].product', () => {
    const items = parseCart(cartReal)
    expect(items.filter((i) => i.kind === 'meal').map((i) => i.name).sort()).toEqual([
      'Chicken Fajita with Rice + Beans',
      'Rainbow Harvest Salad',
      'Teriyaki Chicken with Jasmine Rice',
    ])
    expect(items.filter((i) => i.kind === 'meal').every((m) => m.servings === undefined)).toBe(
      true,
    )
  })

  it('ignores a serving count that is not a whole positive number', () => {
    // Fractional counts are real in the catalogue (a 2.5-serving veggie mix),
    // so a pairing carrying one must fall back to the stepper rather than
    // storing something the planner cannot divide into lanes.
    const odd = {
      bundles: [
        { id: 'x1', pairing: { name: 'Half', servings: 2.5 }, order_details: [] },
        { id: 'x2', pairing: { name: 'Zero', servings: 0 }, order_details: [] },
        { id: 'x3', pairing: { name: 'Null', servings: null }, order_details: [] },
        { id: 'x4', pairing: { name: 'Negative', servings: -2 }, order_details: [] },
      ],
      products: [],
    }
    expect(parseCart(odd).every((i) => i.servings === undefined)).toBe(true)
  })

  it('still reads an older cart that spells it product_id', () => {
    // The synthetic fixture uses the old name; both must keep working.
    expect(parseCart(cart).filter((i) => i.kind === 'meal')).toHaveLength(1)
  })

  it('does not import a recipe ingredient as a grocery of its own', () => {
    expect(parseCart(cartReal).some((i) => i.name === 'Red Bell Pepper')).toBe(false)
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

  it('accepts a version-2 export with servings on a recipe', () => {
    const result = importPayloadSchema.safeParse({
      version: 2,
      route: 'api',
      exportedAt: '2026-12-07T00:00:00Z',
      items: [{ name: 'Vegan Cheese Quesadillas', quantity: 1, kind: 'recipe', servings: 2 }],
    })
    expect(result.success && result.data.items[0].servings).toBe(2)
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
