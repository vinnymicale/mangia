'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { button, card, field } from '@/components/ui'
import { Select } from '@/components/Select'
import { cn } from '@/lib/utils'
import AddRecipe from './AddRecipe'

export interface BrowseRecipe {
  id: string
  title: string
  servings: number | null
  /** "25m · 502 kcal · 35 g protein" */
  facts: string
  tags: string[]
  ingredients: string[]
  picked: boolean
}

const PAGE = 20

/** The whole library, for choosing something that was not suggested. */
export default function RecipeBrowser({ week, recipes }: { week: string; recipes: BrowseRecipe[] }) {
  const [query, setQuery] = useState('')
  const [tag, setTag] = useState('')
  const [shown, setShown] = useState(PAGE)

  const tags = useMemo(
    () => [...new Set(recipes.flatMap((recipe) => recipe.tags))].sort((a, b) => a.localeCompare(b)),
    [recipes],
  )
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = recipes.filter((recipe) => {
    if (tag !== '' && !recipe.tags.includes(tag)) return false
    const text = [recipe.title, ...recipe.ingredients].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          type="search"
          aria-label="Search all recipes"
          placeholder="Search by name or ingredient"
          className={cn(field, 'min-w-0 flex-1 basis-56')}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setShown(PAGE)
          }}
        />
        <Select
          label="Tag"
          options={[{ value: '', label: 'Any' }, ...tags.map((name) => ({ value: name, label: name }))]}
          value={tag}
          onChange={(value) => {
            setTag(value)
            setShown(PAGE)
          }}
        />
      </div>
      {found.length === 0 ? (
        <p className="text-sm text-(--color-ink-2)">No recipe matches that.</p>
      ) : (
        <ul className={cn(card, 'divide-y divide-(--color-border)')}>
          {found.slice(0, shown).map((recipe) => (
            <li key={recipe.id} className="flex items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <Link
                  className="text-sm font-medium hover:text-(--color-accent)"
                  href={`/recipes/${recipe.id}`}
                >
                  {recipe.title}
                </Link>
                {recipe.facts !== '' && (
                  <p className="tnum text-[12px] text-(--color-ink-2)">{recipe.facts}</p>
                )}
              </div>
              <AddRecipe week={week} recipe={recipe} picked={recipe.picked} />
            </li>
          ))}
        </ul>
      )}
      {found.length > shown && (
        <button
          type="button"
          className={button({ variant: 'ghost', size: 'sm' })}
          onClick={() => setShown((count) => count + PAGE)}
        >
          Show more ({found.length - shown} left)
        </button>
      )}
    </div>
  )
}
