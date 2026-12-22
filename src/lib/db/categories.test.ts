import { describe, it, expect } from 'vitest'
import { categorize } from './categories'

describe('categorize', () => {
  it.each(['ground bison', 'filet mignon'])('puts %s with the meat', (name) => {
    expect(categorize(name)).toBe('Meat & Seafood')
  })
})
