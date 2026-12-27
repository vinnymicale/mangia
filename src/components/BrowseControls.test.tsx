// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { RecipeFilters, type RecipeFilterValue } from './BrowseControls'

vi.mock('next/navigation', () => ({ useRouter: vi.fn(), useSearchParams: vi.fn() }))

afterEach(cleanup)

const changed = vi.fn()

function Filters({ tags = [] }: { tags?: string[] }) {
  const [value, setValue] = useState<RecipeFilterValue>({
    tags, sort: 'recent', maxMinutes: '', favorites: '',
  })
  return (
    <RecipeFilters
      tags={['dairy-free', 'gluten-free', 'tacos']}
      value={value}
      onChange={(patch) => {
        changed(patch)
        setValue({ ...value, ...patch })
      }}
    />
  )
}

const box = () => screen.getByRole('combobox', { name: 'Filter by tags' })

describe('the tag filter', () => {
  it('adds one tag after another', () => {
    render(<Filters />)
    fireEvent.focus(box())
    fireEvent.click(screen.getByRole('option', { name: 'tacos' }))
    fireEvent.change(box(), { target: { value: 'gluten free' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(changed).toHaveBeenLastCalledWith({ tags: ['tacos', 'gluten-free'] })
  })

  it('never offers to create a tag', () => {
    render(<Filters />)
    fireEvent.change(box(), { target: { value: 'soup' } })
    expect(within(screen.getByRole('listbox')).queryByRole('option')).toBeNull()
    expect(screen.getByText('No match.')).toBeTruthy()
    fireEvent.blur(box())
    expect((box() as HTMLInputElement).value).toBe('')
  })

  it('removes one tag, or all of them', () => {
    render(<Filters tags={['dairy-free', 'gluten-free', 'tacos']} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove tacos' }))
    expect(changed).toHaveBeenLastCalledWith({ tags: ['dairy-free', 'gluten-free'] })
    fireEvent.click(screen.getByRole('button', { name: 'Clear tags' }))
    expect(changed).toHaveBeenLastCalledWith({ tags: [] })
    expect(screen.queryByRole('button', { name: 'Clear tags' })).toBeNull()
  })
})
