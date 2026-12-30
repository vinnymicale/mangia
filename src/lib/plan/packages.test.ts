import { expect, it } from 'vitest'
import { leftOver } from './packages'

const of = (quantity: number | null, unit: string | null = null) => ({ quantity, unit })

it('says how much of a package a week leaves', () => {
  expect(leftOver('yellow onion', [of(0.5)])).toBe(0.5)
  expect(leftOver('yellow onion', [of(0.5), of(0.5)])).toBeNull()
  expect(leftOver('green kale', [of(2, 'ounce')])).toBeCloseTo(0.8)
  expect(leftOver('guacamole', [of(8, 'tablespoon')])).toBe(0.5)
  expect(leftOver('italian parsley', [of(2, 'tablespoon')])).toBeCloseTo(0.8)
  expect(leftOver('canned black beans', [of(0.33, 'can'), of(0.5, 'can')])).toBeNull()
})

it('does not mind what keeps, or what it cannot measure', () => {
  expect(leftOver('dried oregano', [of(1, 'teaspoon')])).toBeNull()
  expect(leftOver('lime juice', [of(0.5)])).toBeNull()
  expect(leftOver('olive oil', [of(1, 'tablespoon')])).toBeNull()
  expect(leftOver('yellow onion', [of(null)])).toBeNull()
  expect(leftOver('green kale', [of(1, 'handful')])).toBeNull()
})
