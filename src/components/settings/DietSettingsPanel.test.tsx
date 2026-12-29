import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DietSettingsPanel } from './DietSettingsPanel'

afterEach(() => vi.unstubAllGlobals())

describe('DietSettingsPanel', () => {
  it('saves what was typed and ticked, clearing what is empty', async () => {
    const saved = { plan: { recipesPerWeek: 8 }, diet: { required: ['vegan'], avoid: [], prefer: ['high-fiber'] } }
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => saved })
    vi.stubGlobal('fetch', fetchMock)
    render(
      <DietSettingsPanel
        initial={{ plan: { recipesPerWeek: 8, suggestByGoals: true }, diet: { required: [], avoid: ['peanut'], prefer: [] } }}
      />,
    )
    await userEvent.type(screen.getByLabelText('Required tags'), 'Vegan')
    await userEvent.clear(screen.getByLabelText('Ingredients to avoid'))
    await userEvent.click(screen.getByLabelText('High fiber'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(JSON.parse(fetchMock.mock.calls[0][1].body).settings).toEqual({
      'plan.recipesPerWeek': '8', 'diet.required': 'Vegan', 'diet.avoid': null, 'diet.prefer': 'high-fiber',
    })
    // Shown as the server stored it.
    expect(await screen.findByDisplayValue('vegan')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Saved.')
  })
})
