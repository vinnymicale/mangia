'use client'

import { useState } from 'react'
import { field } from '@/components/ui'
import type { WeekRecipe } from '@/lib/db/plan'
import { cn } from '@/lib/utils'
import { RecipeChoice } from '../Dialog'
import { matchesRecipe } from './match'
import type { BrowseRecipe } from './RecipeBrowser'

export interface PickOption {
  id: string
  title: string
  facts: string
}

const heading = 'bg-(--color-surface-hi) px-6 py-2 text-[13px] font-semibold'

/** More than this and another word is quicker than scrolling. */
const MAX_FOUND = 20

/** What could take a pick's place: suggestions, until something is searched for. */
export default function SwapChoices({
  name,
  leftovers,
  options,
  library,
  onLeftovers,
  onSwap,
}: {
  /** The pick being replaced. */
  name: string
  leftovers: WeekRecipe[]
  /** Suggestions, best first. */
  options: PickOption[]
  /** Every recipe, for the search. */
  library: BrowseRecipe[]
  onLeftovers: (itemId: string) => void
  onSwap: (recipeId: string) => void
}) {
  const [query, setQuery] = useState('')
  const searching = query.trim() !== ''
  // A recipe already in the week cannot be swapped in a second time.
  const found = searching
    ? library.filter((recipe) => !recipe.picked && matchesRecipe(recipe, query.trim()))
    : options
  const shown = searching ? found.slice(0, MAX_FOUND) : found

  return (
    <>
      <div className="px-6 pb-4">
        <input
          type="search"
          autoComplete="off"
          aria-label={`Search recipes to swap for ${name}`}
          placeholder="Search all recipes by name or ingredient"
          className={cn(field, 'w-full')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {!searching && leftovers.length > 0 && (
        <section aria-label="Leftovers" className="border-t border-(--color-border)">
          <h3 className={heading}>
            Leftovers
            <span className="font-normal text-(--color-ink-2)"> Drop it, and make more of another</span>
          </h3>
          <ul className="divide-y divide-(--color-border)">
            {leftovers.map((other) => (
              <RecipeChoice
                key={other.itemId}
                recipe={{ id: other.recipeId!, title: other.name, facts: '' }}
                action="Make more"
                onChoose={() => onLeftovers(other.itemId)}
              />
            ))}
          </ul>
        </section>
      )}
      <section
        aria-label={searching ? 'Search results' : 'Another recipe'}
        className="border-t border-(--color-border)"
      >
        <h3 className={heading}>{searching ? 'Search results' : 'Another recipe'}</h3>
        {shown.length === 0 ? (
          <p className="px-6 py-3 text-sm text-(--color-ink-2)">
            {searching ? 'No other recipe matches that.' : 'Nothing else to suggest.'}
          </p>
        ) : (
          <ul className="divide-y divide-(--color-border)">
            {shown.map((option) => (
              <RecipeChoice
                key={option.id}
                recipe={option}
                action="Swap in"
                onChoose={() => onSwap(option.id)}
              />
            ))}
          </ul>
        )}
        {found.length > shown.length && (
          <p className="border-t border-(--color-border) px-6 py-3 text-[13px] text-(--color-ink-2)">
            {found.length - shown.length} more. Add a word to narrow it down.
          </p>
        )}
      </section>
    </>
  )
}
