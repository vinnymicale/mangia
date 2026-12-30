import { expect, it } from 'vitest'
import { defaultColor, inkOn, memberTone } from './member-color'

it('writes on a color in whatever reads best', () => {
  expect(inkOn('#ffffff')).toBe('#000000')
  expect(inkOn('#ffd54a')).toBe('#000000')
  expect(inkOn('#1b2a1d')).toBe('#ffffff')
  expect(inkOn('#7a1fa2')).toBe('#ffffff')
})

it('uses the color someone chose, or one from their place', () => {
  expect(memberTone({ sortOrder: 1, color: '#7a1fa2' })).toEqual({
    solid: '#7a1fa2', fill: '#7a1fa2', ink: '#ffffff',
  })
  expect(memberTone({ sortOrder: 4, color: null }).solid).toBe('var(--p2)')
  expect(defaultColor(3)).toBe(defaultColor(0))
})
