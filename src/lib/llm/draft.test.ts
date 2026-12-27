import { describe, it, expect } from 'vitest'
import { parseDraft, parseLinesAnswer, tidyIngredient } from './draft'
import { explainModelError } from './errors'

const row = (ingredient: string, quantity: number | null = null, unit: string | null = null) => ({
  quantity, unit, ingredient, note: null,
})

describe('tidyIngredient', () => {
  it.each([
    [row('2 cups flour'), row('flour', 2, 'cup')],
    [row('2 cups flour', 2, 'cups'), row('flour', 2, 'cup')],
    [row('cups of flour', 2), row('flour', 2, 'cup')],
    [row('3 eggs'), row('eggs', 3)],
    [row('garlic', 3, 'cloves'), row('garlic', 3, 'clove')],
    // Numbers that belong to the name, or to something else, stay put.
    [row('00 flour', 500, 'g'), row('00 flour', 500, 'gram')],
    [row('5 spice powder'), row('5 spice powder')],
    [row('2% milk', 1, 'cup'), row('2% milk', 1, 'cup')],
    [row('boneless, skinless chicken thighs', 6), row('boneless, skinless chicken thighs', 6)],
  ])('%o', (given, expected) => {
    expect(tidyIngredient(given)).toEqual(expected)
  })
})

describe('parseDraft', () => {
  it('keeps the recipe when the title or a number is unusable', () => {
    const draft = parseDraft(
      JSON.stringify({
        title: '', servings: '4-6', prepMinutes: 7.5, cookMinutes: 0, instructions: ['Mix.', 'Bake.'],
        ingredients: [{ quantity: '1/2', unit: 'tsp', ingredient: 'salt' }, { ingredient: null }],
      }),
    )
    expect(draft).toMatchObject({ title: '', servings: null, prepMinutes: 8, cookMinutes: null, instructions: 'Mix.\nBake.' })
    expect(draft.ingredients).toEqual([row('salt', 0.5, 'teaspoon')])
  })

  it.each(['', 'Sorry, I cannot.', '{"nonsense":true}', 'null'])('refuses %j in plain words', (raw) => {
    expect(() => parseDraft(raw)).toThrow(/AI model sent back an/)
  })
})

it('keeps each cleaned line in its place when one is unusable', () => {
  expect(parseLinesAnswer('[{"ingredient":"salt"},{"ingredient":null},{"ingredient":"oil"}]')).toEqual([
    row('salt'), null, row('oil'),
  ])
})

describe('explainModelError', () => {
  const api = (status: number, message = '{}') => Object.assign(new Error(message), { status })
  it.each([
    [api(503), /overloaded/],
    [api(429, 'Quota exceeded'), /usage limit/],
    [api(429, 'Quota exceeded, limit: 0, model: x'), /plan doesn’t include/],
    [api(429, 'Generate content requests per day limit exceeded, limit: 20'), /today’s free requests/],
    [api(404), /isn’t available/],
    [api(400, 'API key not valid. Please pass a valid API key.'), /API key/],
    [new Error('LLM request failed: 500 oops'), /overloaded/],
    [new DOMException('This operation was aborted', 'AbortError'), /too long/],
    [new TypeError('fetch failed'), /couldn’t be reached/],
  ])('%s', (error, expected) => {
    const problem = explainModelError(error)
    expect(problem.message).toMatch(expected)
    expect(problem.kind).toBe('service')
  })
})
