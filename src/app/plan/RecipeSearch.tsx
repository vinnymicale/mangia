'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Minus, Plus } from 'lucide-react'
import { button, field, label } from '@/components/ui'

interface Result {
  id: string
  title: string
  /** The recipe's own count. Null when it was saved without one. */
  servings: number | null
}

const DEBOUNCE_MS = 200

/**
 * Two ways into the week's list: a recipe already in Mangia, or a name typed
 * by hand for something that isn't saved here yet.
 */
export default function RecipeSearch({
  weekStart,
  /**
   * How many the cook is planning for, used as the starting count on a typed
   * name: a household of two almost always means two servings. Minimum one,
   * so an empty household still tracks.
   */
  defaultServings,
}: {
  weekStart: string
  defaultServings: number
}) {
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Result[]>([])
  const [manual, setManual] = useState('')
  const [manualServings, setManualServings] = useState(defaultServings)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()
  // A slow response for an old query must not overwrite a newer one's results.
  const latest = useRef(0)

  useEffect(() => {
    const q = query.trim()
    if (q === '') {
      setResults([])
      return
    }
    const sequence = ++latest.current
    const timer = setTimeout(() => {
      void (async () => {
        const response = await fetch(`/api/plan/search?q=${encodeURIComponent(q)}`)
        if (!response.ok) return
        const body = (await response.json()) as { results: Result[] }
        if (sequence !== latest.current) return
        setResults(body.results)
      })()
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])

  async function add(item: {
    name: string
    kind: string
    source: string
    recipeId: string | null
    servings: number | null
  }) {
    setError(null)
    const response = await fetch('/api/plan/items', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ weekStart, ...item }),
    })
    if (!response.ok) {
      setError('Could not add that.')
      return
    }
    startTransition(() => router.refresh())
  }

  return (
    <div className="space-y-3">
      <div>
        <label className={label} htmlFor={`search-${weekStart}`}>
          Search Mangia recipes&hellip;
        </label>
        <input
          className={field}
          id={`search-${weekStart}`}
          type="search"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {results.length > 0 && (
          <ul className="mt-2 divide-y divide-(--color-border)">
            {results.map((result) => (
              <li key={result.id}>
                <button
                  className="w-full cursor-pointer py-1.5 text-left text-[14px] text-(--color-ink) transition-colors hover:text-(--color-accent)"
                  type="button"
                  onClick={() =>
                    void add({
                      name: result.title,
                      kind: 'recipe',
                      source: 'mangia',
                      recipeId: result.id,
                      servings: result.servings,
                    }).then(() => {
                      setQuery('')
                      setResults([])
                    })
                  }
                >
                  {result.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <label className={label} htmlFor={`manual-${weekStart}`}>
          + Type a name
        </label>
        <div className="flex items-center gap-2">
          <input
            className={field}
            id={`manual-${weekStart}`}
            type="text"
            value={manual}
            onChange={(event) => setManual(event.target.value)}
          />
          {/*
            Servings is set before adding, not after: the cook knows how many
            the thing they are typing feeds, and a stepper on the row would
            mean adding it wrong and then fixing it.
          */}
          <div
            className="flex shrink-0 items-center gap-0.5"
            role="group"
            aria-label="Servings for the new item"
          >
            <button
              className="cursor-pointer rounded-[5px] p-1 text-(--color-ink-2) transition-colors hover:bg-(--color-surface-hi) hover:text-(--color-ink) disabled:cursor-not-allowed disabled:opacity-40"
              type="button"
              aria-label="One fewer serving"
              disabled={manualServings <= 1}
              onClick={() => setManualServings((n) => Math.max(1, n - 1))}
            >
              <Minus size={14} aria-hidden />
            </button>
            <span className="min-w-[1.25rem] text-center text-[13px] text-(--color-ink)">
              {manualServings}
            </span>
            <button
              className="cursor-pointer rounded-[5px] p-1 text-(--color-ink-2) transition-colors hover:bg-(--color-surface-hi) hover:text-(--color-ink)"
              type="button"
              aria-label="One more serving"
              onClick={() => setManualServings((n) => n + 1)}
            >
              <Plus size={14} aria-hidden />
            </button>
          </div>
          <button
            className={button({ variant: 'secondary' })}
            type="button"
            disabled={manual.trim() === ''}
            onClick={() =>
              void add({
                name: manual.trim(),
                kind: 'manual',
                source: 'manual',
                recipeId: null,
                servings: manualServings,
              }).then(() => {
                setManual('')
                setManualServings(defaultServings)
              })
            }
          >
            Add
          </button>
        </div>
      </div>

      {error && (
        <p className="text-[13px] text-(--color-alert)" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
