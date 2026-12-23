import { describe, expect, it } from 'vitest'
import { parseSwaps, shopHref } from './swaps'

describe('swaps in the address', () => {
  it('reads back what it writes, in order', () => {
    const swaps = [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }]
    const url = new URL(shopHref('2026-12-21', swaps), 'http://x')
    expect(url.searchParams.get('week')).toBe('2026-12-21')
    expect(parseSwaps(url.searchParams.getAll('swap'))).toEqual(swaps)
  })

  it('takes one, none, or nonsense', () => {
    expect(parseSwaps('a.b')).toEqual([{ from: 'a', to: 'b' }])
    expect(parseSwaps(undefined)).toEqual([])
    expect(parseSwaps(['a', '.b', 'a.', 'a.b.c'])).toEqual([])
  })
})
