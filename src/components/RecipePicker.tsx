'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { X } from 'lucide-react'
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
    const text = [recipe.title, recipe.description, ...recipe.tags, ...recipe.ingredients]
      .join(' ')
      .toLowerCase()
    return words.every((word) => text.includes(word))
  })
  const order = ORDER[filters.sort]
  return order ? found.sort(order) : found
}

export function RecipePicker({ recipes }: { recipes: PickableRecipe[] }) {
  const router = useRouter()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [excludeStaples, setExcludeStaples] = useState(true)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<RecipeFilterValue>({ tag: '', sort: 'recent', maxMinutes: '' })
  const [shown, setShown] = useState(PAGE)

  const tags = useMemo(
    () => [...new Set(recipes.flatMap((recipe) => recipe.tags))].sort((a, b) => a.localeCompare(b)),
    [recipes],
  )
  const found = findRecipes(recipes, query, filters)
  const chosen = recipes.filter((recipe) => selected.has(recipe.id))

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function generate() {
    setBusy(true)
    try {
      const response = await fetch('/api/lists', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipeIds: [...selected], excludeStaples }),
      })
      const body = await response.json()
      router.push(`/lists/${body.id}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <h2 className="text-2xl font-bold">Build a list</h2>
      <p className="mt-1.5 text-sm text-(--color-ink-2)">
        Choose the recipes you are cooking and mangia merges their ingredients.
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

      {/* Kept in view whatever is being searched for, so a choice never
          disappears because the search moved on. */}
      {chosen.length > 0 && (
        <ul aria-label="Chosen recipes" className="mt-5 flex flex-wrap gap-2">
          {chosen.map((recipe) => (
            <li key={recipe.id}>
              <button
                type="button"
                aria-label={`Remove ${recipe.title}`}
                onClick={() => toggle(recipe.id)}
                className="flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-(--color-accent-soft) px-2.5 py-1.5 text-left text-[13px] font-medium text-(--color-accent)"
              >
                {recipe.title}
                <X className="size-3.5 shrink-0" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      {found.length === 0 ? (
        <p className="mt-5 text-sm text-(--color-ink-2)">No recipe matches that.</p>
      ) : (
        <ul aria-label="Recipes" className={cn(card, 'mt-5 divide-y divide-(--color-border) overflow-hidden')}>
          {found.slice(0, shown).map((recipe) => (
            <li key={recipe.id}>
              <label
                className={cn(
                  'flex cursor-pointer items-center gap-3 px-5 py-3 transition-colors',
                  selected.has(recipe.id) && 'bg-(--color-accent-soft)/50',
                )}
              >
                <input
                  type="checkbox"
                  className="size-4 shrink-0"
                  aria-label={recipe.title}
                  checked={selected.has(recipe.id)}
                  onChange={() => toggle(recipe.id)}
                />
                <span className="min-w-0 flex-1">{recipe.title}</span>
                {recipe.minutes > 0 && (
                  <span className="tnum shrink-0 text-xs text-(--color-ink-2)">
                    {formatMinutes(recipe.minutes)}
                  </span>
                )}
              </label>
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

      <label className="mt-5 flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4"
          checked={excludeStaples}
          onChange={(event) => setExcludeStaples(event.target.checked)}
        />
        Skip staples I always have
      </label>

      <button
        type="button"
        disabled={busy || selected.size === 0}
        onClick={() => void generate()}
        className={cn(button({ size: 'lg' }), 'mt-5')}
      >
        {busy ? 'Building…' : `Make a list from ${selected.size} recipe${selected.size === 1 ? '' : 's'}`}
      </button>
    </section>
  )
}
