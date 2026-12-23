import { describe, it, expect } from 'vitest'
import { findLink, structurePastedText } from './pastedRecipe'

const names = (text: string) => structurePastedText(text).ingredients.map((row) => row.ingredient)

describe('structurePastedText', () => {
  it('reads a recipe with headings', () => {
    const draft = structurePastedText(`Weeknight Chili
A thick one, for cold nights.

Prep Time: 15 minutes
Cook Time: 1 hour 20 mins
Total Time: 1 hour 35 mins
Servings: 6

## Ingredients:
- 1 lb ground beef
- 1 (28 ounce) can crushed tomatoes with basil and a little garlic, undrained
- salt to taste

**Instructions**
1. Brown the beef.
2. Cook for 10 minutes.

Step 3
Simmer until thick

Notes
Freezes well.`)
    expect(draft).toMatchObject({
      title: 'Weeknight Chili',
      description: 'A thick one, for cold nights.',
      prepMinutes: 15, cookMinutes: 80, servings: 6,
      instructions: 'Brown the beef.\nCook for 10 minutes.\nSimmer until thick',
      notes: 'Freezes well.',
    })
    expect(draft.ingredients).toHaveLength(3)
    expect(draft.ingredients[0]).toMatchObject({ quantity: 1, unit: 'pound', ingredient: 'ground beef', confidence: 'high' })
    expect(draft.ingredients[2].confidence).toBe('low')
  })

  it('reads one without headings', () => {
    const draft = structurePastedText(`Lemon Bars
Serves 8
1 cup flour
1/2 cup butter
a pinch of salt

Press the flour and butter into a pan.
Bake 20 minutes.`)
    expect(draft).toMatchObject({
      title: 'Lemon Bars', servings: 8, cookMinutes: null,
      instructions: 'Press the flour and butter into a pan.\nBake 20 minutes.',
    })
    expect(draft.ingredients.map((row) => row.ingredient)).toEqual(['flour', 'butter', 'a pinch of salt'])
  })

  it('starts the method at a block with no amounts, sentences or not', () => {
    const draft = structurePastedText('Toast\n2 slices bread\nbutter\n\nToast the bread\nButter it')
    expect(draft.ingredients).toHaveLength(2)
    expect(draft.instructions).toBe('Toast the bread\nButter it')
  })

  it('takes a bare list as ingredients only', () => {
    expect(names('2 cups flour\n1 tsp salt\na glug of olive oil')).toEqual(['flour', 'salt', 'a glug of olive oil'])
    expect(names('eggs\nbacon\nparmesan')).toEqual(['eggs', 'bacon', 'parmesan'])
    expect(structurePastedText('eggs\nbacon').title).toBe('')
  })

  it('keeps a title above a list with no method', () => {
    expect(structurePastedText('Granola\n3 cups oats\n1 cup nuts')).toMatchObject({ title: 'Granola', instructions: '' })
  })

  it('keeps the names of ingredient groups out of the ingredients', () => {
    const draft = structurePastedText('Tacos\nIngredients\nFor the slaw:\n1 cabbage\nMethod\nShred it.')
    expect(draft.ingredients).toHaveLength(1)
    expect(draft.notes).toBe('For the slaw:')
  })

  it('loses nothing when it finds no recipe', () => {
    const draft = structurePastedText('Remember to ask Ida about the gravy she made in 1974.')
    expect(draft.notes).toContain('1974')
    expect(structurePastedText(' \n ').ingredients).toEqual([])
  })
})

describe('findLink', () => {
  it('finds an address on its own or in a shared message', () => {
    expect(findLink(' https://example.com/chili ')).toBe('https://example.com/chili')
    expect(findLink('Look at this! https://vt.tiktok.com/abc/')).toBe('https://vt.tiktok.com/abc/')
    expect(findLink('www.example.com/chili')).toBe('https://www.example.com/chili')
  })

  it('leaves a recipe that mentions one alone', () => {
    expect(findLink('Chili\n1 lb beef\nfrom https://example.com')).toBeNull()
    expect(findLink('1/2 cup milk')).toBeNull()
  })
})
