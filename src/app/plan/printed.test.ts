import { describe, expect, it } from 'vitest'
import type { SlotEntry } from '@/lib/db/plan'
import { slotKey } from '@/lib/plan/dates'
import { printedMeal } from './printed'

const DAY = new Date('2026-12-28T00:00:00Z')
const ANA = { id: 'a', name: 'Ana' }
const BEN = { id: 'b', name: 'Ben' }

function week(lanes: [string | null, [name: string, servings: number, kind?: string][]][]) {
  const slots: Record<string, SlotEntry[]> = {}
  for (const [memberId, entries] of lanes) {
    slots[slotKey(DAY, 'dinner', memberId)] = entries.map(([name, servings, kind = 'recipe'], i) => ({
      id: `${memberId}-${i}`,
      itemId: name,
      name,
      kind,
      memberId,
      servings,
      sortOrder: i,
      recipeHref: null,
    }))
  }
  return { slots }
}
const meal = (lanes: Parameters<typeof week>[0], members = [ANA, BEN]) =>
  printedMeal(week(lanes), DAY, 'dinner', members).map(({ name, who }) => [name, who])

describe('printedMeal', () => {
  it('names a dish once, and nobody, when everyone has it', () => {
    expect(meal([['a', [['Tacos', 1]]], ['b', [['Tacos', 1]]]])).toEqual([['Tacos', '']])
    expect(meal([['a', [['Tacos', 2]]], ['b', [['Tacos', 2]]]])).toEqual([['Tacos', '×2']])
  })

  it('says who has how much when it differs', () => {
    expect(meal([['a', [['Tacos', 1.5]]], ['b', [['Tacos', 1]]]])).toEqual([['Tacos', 'Ana ×1.5, Ben']])
    expect(meal([['a', [['Tacos', 1]]], ['b', [['Soup', 1]]]])).toEqual([
      ['Tacos', 'Ana'],
      ['Soup', 'Ben'],
    ])
  })

  it('puts quick adds after the dishes', () => {
    expect(meal([['a', [['Shake', 1, 'quick'], ['Tacos', 1]]]])).toEqual([
      ['Tacos', 'Ana'],
      ['Shake', 'Ana'],
    ])
  })

  it('works with nobody in the household, and for a meal nobody has been given', () => {
    expect(meal([[null, [['Tacos', 1]]]], [])).toEqual([['Tacos', '']])
    expect(meal([[null, [['Tacos', 1]]]])).toEqual([['Tacos', '']])
    expect(meal([])).toEqual([])
  })
})
