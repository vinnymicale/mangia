import { describe, expect, it } from 'vitest'
import { noteAlternatives, offersChoice } from './names'

describe('offersChoice', () => {
  it.each([
    ['lite spuds or sweet potato', null],
    ['lite spuds', 'or sweet potato, diced'],
  ])('sees one in %s / %s', (name, note) => expect(offersChoice(name, note)).toBe(true))

  it.each([
    ['salt & pepper', null],
    ['orange', 'organic'],
    ['garlic', '2 or 3 cloves'],
  ])('sees none in %s / %s', (name, note) => expect(offersChoice(name, note)).toBe(false))
})

describe('noteAlternatives', () => {
  it.each([
    [null, ['sweet potatoes'], 'or sweet potatoes'],
    ['diced', ['sweet potatoes'], 'or sweet potatoes, diced'],
    ['or sweet potato, diced', ['sweet potatoes'], 'or sweet potatoes, diced'],
    ['or sweet potato', ['sweet potatoes', 'yams'], 'or sweet potatoes or yams'],
    // Something else entirely, so it is kept.
    ['or carrots', ['sweet potatoes'], 'or sweet potatoes, or carrots'],
  ])('%s with %s', (note, others, expected) => {
    expect(noteAlternatives(note, others)).toBe(expected)
  })
})
