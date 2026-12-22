import { describe, it, expect, vi } from 'vitest'
import { importFromUrl, htmlToText } from './webImporter'
import type { LlmProvider, RecipeDraft } from '@/lib/llm/types'

const JSONLD_PAGE = `<html><head><script type="application/ld+json">${JSON.stringify(
  {
    '@type': 'Recipe',
    name: 'Structured Stew',
    recipeIngredient: ['1 lb beef'],
    recipeInstructions: 'Stew it.',
  },
)}</script></head><body>ignored</body></html>`

/** A `Recipe` block with a name and nothing to cook from. */
const HOLLOW_JSONLD_PAGE = `<html><head><script type="application/ld+json">${JSON.stringify(
  { '@type': 'Recipe', name: 'Structured Stew' },
)}</script></head><body><h1>Grandma Cookies</h1><p>2 cups flour</p></body></html>`

const PLAIN_PAGE = `<html><head><style>.x{color:red}</style></head>
  <body><script>var a=1</script><h1>Grandma Cookies</h1>
  <p>2 cups flour</p><p>Bake at 350.</p></body></html>`

function fakeProvider(draft: RecipeDraft): LlmProvider {
  return {
    name: 'fake',
    extractRecipe: vi.fn(async () => draft),
    extractRecipeFromImage: vi.fn(async () => draft),
    extractRecipeFromVideo: vi.fn(async () => draft),
    parseIngredientLines: vi.fn(async () => []),
    matchFoods: vi.fn(),
    estimateUnitWeights: vi.fn(),
    estimateNutrition: vi.fn(),
    judgeFlyerPairs: vi.fn(),
  }
}

/** What a model returns when it read the page and found no recipe in it. */
const EMPTY_DRAFT: RecipeDraft = {
  title: 'Cookie Blog',
  description: null,
  instructions: '',
  servings: null,
  prepMinutes: null,
  cookMinutes: null,
  ingredients: [],
  tags: [],
}

const LLM_DRAFT: RecipeDraft = {
  title: 'Grandma Cookies',
  description: null,
  instructions: '1. Bake at 350.',
  servings: null,
  prepMinutes: null,
  cookMinutes: null,
  ingredients: [
    { quantity: 2, unit: 'cup', ingredient: 'flour', note: null },
  ],
  tags: [],
}

describe('htmlToText', () => {
  it('drops script and style content', () => {
    const text = htmlToText(PLAIN_PAGE)
    expect(text).not.toContain('var a=1')
    expect(text).not.toContain('color:red')
    expect(text).toContain('Grandma Cookies')
  })

  it('collapses runs of whitespace', () => {
    expect(htmlToText('<p>a</p>\n\n\n<p>b</p>')).toBe('a\nb')
  })
})

describe('importFromUrl', () => {
  it('uses json-ld when the page provides it and never calls the llm', async () => {
    const provider = fakeProvider(LLM_DRAFT)
    const result = await importFromUrl('https://example.com/stew', {
      fetchHtml: async () => JSONLD_PAGE,
      provider,
    })
    expect(result.method).toBe('jsonld')
    expect(result.draft.title).toBe('Structured Stew')
    expect(provider.extractRecipe).not.toHaveBeenCalled()
  })

  it('records the source url', async () => {
    const result = await importFromUrl('https://example.com/stew', {
      fetchHtml: async () => JSONLD_PAGE,
      provider: fakeProvider(LLM_DRAFT),
    })
    expect(result.sourceUrl).toBe('https://example.com/stew')
  })

  it('falls back to the llm when there is no json-ld', async () => {
    const provider = fakeProvider(LLM_DRAFT)
    const result = await importFromUrl('https://example.com/cookies', {
      fetchHtml: async () => PLAIN_PAGE,
      provider,
    })
    expect(result.method).toBe('llm')
    expect(result.draft.title).toBe('Grandma Cookies')
    expect(provider.extractRecipe).toHaveBeenCalledOnce()
  })

  // A page can carry a Recipe block with a name and nothing else -- a common
  // shape on sites that stamp the markup on every page, recipe or not. The
  // prose may still hold the recipe, so the structured rung defers.
  it('climbs past a json-ld block with nothing to cook from', async () => {
    const provider = fakeProvider(LLM_DRAFT)
    const result = await importFromUrl('https://example.com/cookies', {
      fetchHtml: async () => HOLLOW_JSONLD_PAGE,
      provider,
    })
    expect(result.method).toBe('llm')
    expect(result.draft.title).toBe('Grandma Cookies')
    expect(provider.extractRecipe).toHaveBeenCalledOnce()
  })

  // Returning this draft is how an import came back blank and still called
  // itself a success; the model rung is the last one, so it throws.
  it('reports a failure when the model finds no recipe on the page', async () => {
    await expect(
      importFromUrl('https://example.com/blog', {
        fetchHtml: async () => PLAIN_PAGE,
        provider: fakeProvider(EMPTY_DRAFT),
      }),
    ).rejects.toThrow(/no recipe could be found/i)
  })

  it('rejects a non-http url', async () => {
    await expect(
      importFromUrl('file:///etc/passwd', {
        fetchHtml: async () => '',
        provider: fakeProvider(LLM_DRAFT),
      }),
    ).rejects.toThrow(/http/i)
  })

  it('surfaces a fetch failure with the url', async () => {
    await expect(
      importFromUrl('https://example.com/gone', {
        fetchHtml: async () => {
          throw new Error('404')
        },
        provider: fakeProvider(LLM_DRAFT),
      }),
    ).rejects.toThrow(/example.com\/gone/)
  })
})

describe('importFromUrl SSRF guard', () => {
  it('refuses to fetch a private address with the real fetcher', async () => {
    await expect(importFromUrl('http://127.0.0.1:8080/admin')).rejects.toThrow(
      /private address/,
    )
  })

  it('refuses the cloud metadata endpoint', async () => {
    await expect(
      importFromUrl('http://169.254.169.254/latest/meta-data/'),
    ).rejects.toThrow(/private address/)
  })
})
