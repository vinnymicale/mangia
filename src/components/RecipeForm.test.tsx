import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RecipeForm, EMPTY_RECIPE } from './RecipeForm'
import type { ParsedIngredient } from '@/lib/parsing/types'
import { EMPTY_NUTRIENTS } from '@/lib/nutrition/types'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }))

function respond(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }))
}

const LIBRARY = [
  { name: 'black pepper', aliases: ['pepper'] },
  { name: 'butter', aliases: [] },
  { name: 'onion', aliases: [] },
  { name: 'salt', aliases: [] },
]
const TAGS = [{ name: 'dairy-free' }, { name: 'gluten-free' }, { name: 'pasta' }]

function line(ingredient: string, over: Partial<ParsedIngredient> = {}): ParsedIngredient {
  return { quantity: null, unit: null, ingredient, note: null, rawText: ingredient, confidence: 'high', ...over }
}

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  push.mockClear()
  fetchMock = vi.fn((url: string) => {
    if (url === '/api/ingredients/names') return respond({ ingredients: LIBRARY })
    if (url === '/api/tags') return respond(TAGS)
    return respond({ id: 'r1' })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

function savedBody() {
  const call = fetchMock.mock.calls.find(([url]) => String(url).startsWith('/api/recipes'))
  return JSON.parse((call![1] as RequestInit).body as string)
}

describe('RecipeForm nutrition', () => {
  it('sends no override when the fields are left empty', async () => {
    render(<RecipeForm initial={{ ...EMPTY_RECIPE, title: 'Soup' }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(savedBody().nutritionOverride).toBeNull()
    expect(push).toHaveBeenCalledWith('/recipes/r1')
  })

  it('sends the values and note typed in', async () => {
    render(<RecipeForm initial={{ ...EMPTY_RECIPE, title: 'Soup' }} />)
    await userEvent.click(screen.getByText('Nutrition (optional)'))
    await userEvent.type(screen.getByLabelText('Calories (kcal)'), '320')
    await userEvent.type(screen.getByLabelText('Note'), 'From the label')
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(savedBody().nutritionOverride).toEqual({ ...EMPTY_NUTRIENTS, kcal: 320, note: 'From the label' })
  })

  it('clears a stored override when every value is blanked', async () => {
    render(
      <RecipeForm
        initial={{
          ...EMPTY_RECIPE, id: 'r1', title: 'Soup',
          nutritionOverride: { ...EMPTY_NUTRIENTS, kcal: 410, note: 'From source page' },
        }}
      />,
    )
    await userEvent.click(screen.getByText('Nutrition (optional)'))
    expect(screen.getByLabelText('Note')).toHaveValue('From source page')
    await userEvent.clear(screen.getByLabelText('Calories (kcal)'))
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(savedBody().nutritionOverride).toBeNull()
  })

  it('refuses a negative value without saving', async () => {
    render(<RecipeForm initial={{ ...EMPTY_RECIPE, title: 'Soup' }} />)
    await userEvent.click(screen.getByText('Nutrition (optional)'))
    await userEvent.type(screen.getByLabelText('Fat (g)'), '-2')
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/recipes'))).toBe(false)
  })
})

describe('RecipeForm tags', () => {
  it('picks an existing tag typed another way instead of making a second', async () => {
    render(<RecipeForm initial={{ ...EMPTY_RECIPE, title: 'Soup' }} />)
    const box = screen.getByRole('combobox', { name: 'Tags' })
    await userEvent.type(box, 'gluten free')
    expect(await screen.findByRole('option', { name: 'gluten-free' })).toBeVisible()
    expect(screen.queryByRole('option', { name: /create/i })).toBeNull()
    await userEvent.type(box, '{Enter}')
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(savedBody().tags).toEqual(['gluten-free'])
  })

  it('creates a tag nothing matches, and removes a chosen one', async () => {
    render(<RecipeForm initial={{ ...EMPTY_RECIPE, title: 'Soup', tags: ['pasta'] }} />)
    await userEvent.type(screen.getByRole('combobox', { name: 'Tags' }), 'weeknight')
    await userEvent.click(screen.getByRole('option', { name: /create/i }))
    await userEvent.click(screen.getByRole('button', { name: 'Remove pasta' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(savedBody().tags).toEqual(['weeknight'])
  })

  it('adds nothing on Enter in an empty box', async () => {
    render(<RecipeForm initial={{ ...EMPTY_RECIPE, title: 'Soup' }} />)
    await userEvent.type(screen.getByRole('combobox', { name: 'Tags' }), '{Enter}')
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull()
    expect(push).not.toHaveBeenCalled()
  })

  it('spells imported tags the way the library does', async () => {
    render(<RecipeForm initial={{ ...EMPTY_RECIPE, title: 'Soup', tags: ['Gluten Free', 'spicy'] }} />)
    expect(await screen.findByRole('button', { name: 'Remove gluten-free' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Remove spicy' })).toBeVisible()
  })
})

describe('RecipeForm new ingredients', () => {
  async function open(ingredients: ParsedIngredient[]) {
    render(<RecipeForm initial={{ ...EMPTY_RECIPE, title: 'Soup', ingredients }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    const heading = await screen.findByText('New to your library')
    return within(heading.closest('section')!)
  }

  it('saves one line as several when it matches several ingredients', async () => {
    const prompt = await open([line('salt & pepper', { quantity: 1, unit: 'teaspoon' })])
    const box = prompt.getByRole('combobox')
    await userEvent.type(box, 'salt{Enter}')
    // Found by the other name it goes by.
    await userEvent.type(box, 'pepper{Enter}')
    await userEvent.click(screen.getByRole('button', { name: 'Confirm and save' }))
    expect(savedBody().ingredients).toMatchObject([
      { ingredient: 'salt', quantity: 1, unit: 'teaspoon' },
      { ingredient: 'black pepper', quantity: 1, unit: 'teaspoon' },
    ])
    expect(savedBody().aliases).toEqual([])
  })

  it('keeps a choice of ingredients as one line', async () => {
    const prompt = await open([
      line('margarine', { quantity: 2, unit: 'tablespoon', note: 'or butter, melted' }),
    ])
    const box = prompt.getByRole('combobox')
    await userEvent.type(box, 'onion{Enter}')
    await userEvent.type(box, 'butter{Enter}')
    // The line says "or", so that is where it starts.
    expect(prompt.getByRole('radio', { name: 'Any one of these' })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Confirm and save' }))
    expect(savedBody().ingredients).toMatchObject([
      { ingredient: 'onion', quantity: 2, unit: 'tablespoon', note: 'or butter, melted' },
    ])
    expect(savedBody().ingredients).toHaveLength(1)
    expect(savedBody().aliases).toEqual([])
  })

  it('lets the cook say a line is a choice', async () => {
    const prompt = await open([line('salt & pepper')])
    const box = prompt.getByRole('combobox')
    await userEvent.type(box, 'salt{Enter}')
    await userEvent.type(box, 'pepper{Enter}')
    expect(prompt.getByRole('radio', { name: 'All of these' })).toBeChecked()
    await userEvent.click(prompt.getByRole('radio', { name: 'Any one of these' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm and save' }))
    expect(savedBody().ingredients).toMatchObject([{ ingredient: 'salt', note: 'or black pepper' }])
  })

  it('remembers a single match as another name', async () => {
    const prompt = await open([line('Yellow Onions')])
    await userEvent.click(prompt.getByRole('combobox'))
    // The likely match leads the list.
    expect(prompt.getAllByRole('option')[0]).toHaveTextContent('onion')
    await userEvent.click(prompt.getAllByRole('option')[0])
    await userEvent.click(screen.getByRole('button', { name: 'Confirm and save' }))
    expect(savedBody().aliases).toEqual([{ alias: 'yellow onions', canonical: 'onion' }])
    expect(savedBody().ingredients).toHaveLength(1)
  })

  it('follows changes to the lines above', async () => {
    const prompt = await open([line('gochujang'), line('buttr'), line('miso')])
    await userEvent.click(screen.getByRole('button', { name: 'Remove line 1' }))
    expect(prompt.queryByText('gochujang')).toBeNull()

    const field = screen.getByLabelText('Ingredient for line 1')
    await userEvent.clear(field)
    await userEvent.type(field, 'butter')
    expect(prompt.queryByText('buttr')).toBeNull()
    expect(prompt.getByText('miso')).toBeVisible()

    await userEvent.type(screen.getByLabelText('Ingredient for line 2'), ' paste')
    expect(prompt.getByText('miso paste')).toBeVisible()

    await userEvent.click(screen.getByRole('button', { name: 'Remove line 2' }))
    await waitFor(() => expect(screen.queryByText('New to your library')).toBeNull())
    expect(screen.getByRole('button', { name: 'Save recipe' })).toBeVisible()
  })

  it('deletes only the chosen line', async () => {
    render(
      <RecipeForm
        initial={{
          ...EMPTY_RECIPE, title: 'Soup',
          ingredients: [
            line('salt', { quantity: 1, unit: 'teaspoon', note: 'fine' }),
            line('butter', { quantity: 2, unit: 'tablespoon', note: 'cold' }),
            line('onion', { quantity: 3, note: 'diced' }),
          ],
        }}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Remove line 1' }))
    const shown = (name: string) => [1, 2].map((n) => screen.getByLabelText<HTMLInputElement>(`${name} for line ${n}`).value)
    expect(shown('Quantity')).toEqual(['2', '3'])
    expect(shown('Unit')).toEqual(['tablespoon', ''])
    expect(shown('Ingredient')).toEqual(['butter', 'onion'])
    expect(shown('Note')).toEqual(['cold', 'diced'])
  })

  it('asks for a name when a line has only an amount', async () => {
    render(<RecipeForm initial={{ ...EMPTY_RECIPE, title: 'Soup', ingredients: [line('', { quantity: 2 })] }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(screen.getByRole('alert')).toHaveTextContent('no ingredient')
  })
})
