import { describe, it, expect } from 'vitest'
import { categorize } from './categories'

describe('categorize', () => {
  it.each(['ground bison', 'filet mignon'])('puts %s with the meat', (name) => {
    expect(categorize(name)).toBe('Meat & Seafood')
  })

  it.each([
    ['russet potatoes', 'Produce'],
    ['cherry tomatoes', 'Produce'],
    ['fresh dill', 'Produce'],
    ['dried dill', 'Spices'],
    ['garlic and herb seasoning', 'Spices'],
    ['canned diced tomatoes', 'Pantry'],
    ['sun-dried tomatoes', 'Pantry'],
    ['gluten-free sesame ginger dressing', 'Pantry'],
    ['gluten-free penne', 'Pantry'],
    ['gluten-free frozen potato tots', 'Frozen'],
    ['lime juice', 'Produce'],
    ['dairy-free tzatziki', 'Dairy & Eggs'],
    ['paper towels', 'Household'],
    ['dish soap', 'Household'],
    ['birthday candles', null],
  ])('finds %s in %s', (name, aisle) => {
    expect(categorize(name)).toBe(aisle)
  })
})
