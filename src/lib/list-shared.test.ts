import { describe, it, expect } from 'vitest'
import { groupByAisle } from './list-shared'

describe('groupByAisle', () => {
  it('walks the store in order, keeps added order within, and ends with the rest', () => {
    const rows = [
      { id: 'candles', category: null },
      { id: 'milk', category: 'Dairy & Eggs' },
      { id: 'kale', category: 'Produce' },
      { id: 'eggs', category: 'Dairy & Eggs' },
    ]
    expect(groupByAisle(rows).map(([aisle, group]) => [aisle, group.map((row) => row.id)])).toEqual([
      ['Produce', ['kale']],
      ['Dairy & Eggs', ['milk', 'eggs']],
      ['Other', ['candles']],
    ])
  })
})
