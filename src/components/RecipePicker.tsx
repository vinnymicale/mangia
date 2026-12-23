'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { AddToList } from '@/components/AddToList'
import { RecipeFilters, type RecipeFilterValue } from '@/components/BrowseControls'
import { button, card, field } from '@/components/ui'
import { cn, formatMinutes } from '@/lib/utils'

export interface PickableRecipe {
  id: string
  title: string
  description: string | null
  /** Prep and cook together; 0 when neither is known. */
  minutes: number
  cookedAt: number | null
  tags: string[]
  ingredients: string[]
  favorite: boolean
}

/** Few enough to take in at a glance; the rest are a search away. */
const PAGE = 8

/** The same orders the Recipes page offers. Recipes arrive newest first. */
const ORDER: Record<string, (a: PickableRecipe, b: PickableRecipe) => number> = {
  title: (a, b) => a.title.localeCompare(b.title),
  time: (a, b) => a.minutes - b.minutes,
  cooked: (a, b) => (b.cookedAt ?? 0) - (a.cookedAt ?? 0),
}

function findRecipes(recipes: PickableRecipe[], query: string, filters: RecipeFilterValue) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const max = Number.parseInt(filters.maxMinutes, 10)
  const found = recipes.filter((recipe) => {
    if (filters.tag !== '' && !recipe.tags.includes(filters.tag)) return false
    if (max > 0 && recipe.minutes > max) return false
    if (filters.favorites === '1' && !recipe.favorite) return false
    const text = [recipe.title, recipe.description, ...recipe.tags, ...recipe.ingredients]
      .join(' ')
      .toLowerCase()
    return words.every((word) => text.includes(word))
  })
  const order = ORDER[filters.sort]
  return order ? found.sort(order) : found
}

/** Finds recipes to put on the shopping list, without showing the whole library. */
export function RecipePicker({ recipes, onList }: {
  recipes: PickableRecipe[]
  /** How many times over each recipe on the list is wanted, by id. */
  onList: Record<string, number>
}) {
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<RecipeFilterValue>({
    tag: '', sort: 'recent', maxMinutes: '', favorites: '',
  })
  const [shown, setShown] = useState(PAGE)

  const tags = useMemo(
    () => [...new Set(recipes.flatMap((recipe) => recipe.tags))].sort((a, b) => a.localeCompare(b)),
    [recipes],
  )
  const found = findRecipes(recipes, query, filters)

  return (
    <section aria-labelledby="add-recipes">
      <h2 id="add-recipes" className="text-2xl font-bold">
        Add a recipe
      </h2>
      <p className="mt-1.5 text-sm text-(--color-ink-2)">
        Its ingredients go on the list, without your staples.
      </p>

      <div className="mt-5 space-y-3">
        <input
          type="search"
          aria-label="Search recipes to add"
          placeholder="Search by name or ingredient"
          className={field}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setShown(PAGE)
          }}
        />
        <RecipeFilters
          compact
          tags={tags}
          value={filters}
          onChange={(key, value) => {
            setFilters((current) => ({ ...current, [key]: value }))
            setShown(PAGE)
          }}
        />
      </div>

      {found.length === 0 ? (
        <p className="mt-5 text-sm text-(--color-ink-2)">No recipe matches that.</p>
      ) : (
        <ul aria-label="Recipes" className={cn(card, 'mt-5 divide-y divide-(--color-border) overflow-hidden')}>
          {found.slice(0, shown).map((recipe) => (
            <li key={recipe.id} className="flex items-center gap-3 py-2 pr-2.5 pl-5">
              <div className="min-w-0 flex-1">
                <Link href={`/recipes/${recipe.id}`} className="text-sm font-medium hover:text-(--color-accent)">
                  {recipe.title}
                </Link>
                {recipe.minutes > 0 && (
                  <p className="tnum text-xs text-(--color-ink-2)">{formatMinutes(recipe.minutes)}</p>
                )}
              </div>
              <AddToList recipe={recipe} onList={onList[recipe.id] ?? 0} compact />
            </li>
          ))}
        </ul>
      )}
      {found.length > shown && (
        <button
          type="button"
          className={cn(button({ variant: 'ghost', size: 'sm' }), 'mt-2')}
          onClick={() => setShown((count) => count + PAGE * 2)}
        >
          Show more ({found.length - shown} left)
        </button>
      )}
    </section>
  )
}
