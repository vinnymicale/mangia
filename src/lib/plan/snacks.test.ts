import { expect, it } from 'vitest'
import { SNACK_IDEAS } from './snacks'
import { MACRO_KEYS } from './macros'
import { buyNames } from './buy'

it('has plenty of snacks, each with every macro and something to buy', () => {
  expect(SNACK_IDEAS.length).toBeGreaterThanOrEqual(25)
  expect(new Set(SNACK_IDEAS.map((snack) => snack.name)).size).toBe(SNACK_IDEAS.length)
  for (const snack of SNACK_IDEAS) {
    for (const key of MACRO_KEYS) expect(snack[key], `${snack.name} ${key}`).toBeGreaterThanOrEqual(0)
    expect(snack.buy).not.toBe('')
  }
})

it('has calories that match the macros', () => {
  for (const { name, kcal, protein, carbs, fat, fiber } of SNACK_IDEAS) {
    // Fiber gives about half of what other carbs do, and fruit acids a little.
    const sum = protein! * 4 + (carbs! - fiber!) * 4 + fiber! * 2 + fat! * 9
    expect(Math.abs(sum - kcal!), `${name}: ${sum} vs ${kcal}`).toBeLessThan(Math.max(20, kcal! * 0.2))
  }
})

it('names nothing with gluten or dairy', () => {
  const risky = /\b(wheat|bread|pretzels?|crackers?|barley|rye|cheese|yogurt|milk chocolate|cream|whey|butter)\b/i
  for (const { name, buy } of SNACK_IDEAS) {
    expect(`${name} ${buy}`.replace(/(almond) (butter|milk)/gi, '')).not.toMatch(risky)
  }
})

it('buys a quick add by its parts, or by name', () => {
  expect(buyNames({ name: 'Rice', buy: null })).toEqual(['Rice'])
  expect(buyNames({ name: 'A', buy: 'apples, , almond butter' })).toEqual(['apples', 'almond butter'])
})
