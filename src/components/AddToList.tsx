'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ListPlus, X } from 'lucide-react'
import { button, card, field } from '@/components/ui'
import { cn } from '@/lib/utils'

interface ListOption {
  id: string
  name: string
  /** Worked out from a week's plan, so adding here adds to the plan. */
  weekly: boolean
  hasRecipe: boolean
}

/** Puts a recipe's ingredients on a shopping list, from wherever it is shown. */
export function AddToList({
  recipe,
  compact = false,
}: {
  recipe: { id: string; title: string }
  /** The small version, for a recipe card. */
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={compact ? `Add ${recipe.title} to a list` : undefined}
        onClick={() => setOpen(true)}
        className={
          compact
            ? cn(button({ variant: 'ghost', size: 'sm' }), 'gap-1.5 px-2.5 text-xs text-(--color-accent)')
            : button({ variant: 'secondary', size: 'lg' })
        }
      >
        <ListPlus className="size-4" aria-hidden />
        Add to list
      </button>
      {/* Mounted only while open: the Recipes page has one of these per card. */}
      {open && <ListDialog recipe={recipe} onClose={() => setOpen(false)} />}
    </>
  )
}

function ListDialog({
  recipe,
  onClose,
}: {
  recipe: { id: string; title: string }
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [lists, setLists] = useState<ListOption[] | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ id: string; name: string } | null>(null)

  useEffect(() => {
    dialog.current?.showModal()
    let current = true
    fetch(`/api/lists?recipeId=${encodeURIComponent(recipe.id)}`)
      .then(async (response) => {
        if (!response.ok) throw new Error()
        const body: { lists: ListOption[] } = await response.json()
        if (current) setLists(body.lists)
      })
      .catch(() => current && setError('Could not load your lists.'))
    return () => {
      current = false
    }
  }, [recipe.id])

  async function send(url: string, body: unknown): Promise<{ id?: string } | null> {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) throw new Error()
      return await response.json()
    } catch {
      setError('Could not add it. Try again.')
      return null
    } finally {
      setBusy(false)
    }
  }

  async function addTo(list: ListOption) {
    if ((await send(`/api/lists/${list.id}/recipes`, { recipeId: recipe.id })) === null) return
    setLists((rows) => rows && rows.map((row) => (row.id === list.id ? { ...row, hasRecipe: true } : row)))
    setDone(list)
  }

  async function create() {
    const typed = name.trim()
    const made = await send('/api/lists', { recipeIds: [recipe.id], name: typed || undefined })
    if (!made?.id) return
    const list = { id: made.id, name: typed || 'your new list' }
    setLists((rows) => [
      { ...list, name: typed || 'New list', weekly: false, hasRecipe: true },
      ...(rows ?? []),
    ])
    setName('')
    setDone(list)
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`add-to-list-${recipe.id}`}
      onClose={onClose}
      // A click that lands on the dialog itself is a click on the backdrop.
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close()
      }}
      className={cn(
        card,
        'm-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md overflow-y-auto p-0 text-(--color-ink)',
        'backdrop:bg-(--color-ink)/40',
      )}
    >
      <div className="relative p-6">
        <button
          type="button"
          aria-label="Close"
          onClick={() => dialog.current?.close()}
          className={cn(button({ variant: 'ghost', size: 'sm' }), 'absolute top-4 right-4 px-2')}
        >
          <X className="size-4" aria-hidden />
        </button>
        <h2 id={`add-to-list-${recipe.id}`} className="pr-10 text-xl font-bold">
          Add to a list
        </h2>
        <p className="mt-1 pr-10 text-sm text-(--color-ink-2)">{recipe.title}</p>

        {lists === null && error === null && (
          <p className="mt-5 text-sm text-(--color-ink-2)">Loading your lists…</p>
        )}
        {lists !== null && lists.length > 0 && (
          <ul className="mt-5 max-h-[40dvh] divide-y divide-(--color-border) overflow-y-auto border-y border-(--color-border)">
            {lists.map((list) => (
              <li key={list.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1 text-sm font-medium">
                  {list.name}
                  {list.weekly && !list.hasRecipe && (
                    <p className="text-xs font-normal text-(--color-ink-2)">
                      Goes on that week’s plan too
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label={list.hasRecipe ? `Already on ${list.name}` : `Add to ${list.name}`}
                  disabled={busy || list.hasRecipe}
                  onClick={() => void addTo(list)}
                  className={button({ variant: 'secondary', size: 'sm' })}
                >
                  {list.hasRecipe ? 'Added' : 'Add'}
                </button>
              </li>
            ))}
          </ul>
        )}

        <form
          className="mt-5 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void create()
          }}
        >
          <input
            aria-label="New list name"
            placeholder="New list name (optional)"
            className={cn(field, 'min-w-0 flex-1 py-2 text-sm')}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" disabled={busy} className={button({ size: 'sm' })}>
            New list
          </button>
        </form>

        {error && (
          <p role="alert" className="mt-4 text-sm text-(--color-alert)">
            {error}
          </p>
        )}
        {done && (
          <p role="status" className="mt-4 text-sm">
            Added to {done.name}.{' '}
            <Link className="underline underline-offset-2" href={`/lists/${done.id}`}>
              Open it
            </Link>
          </p>
        )}
      </div>
    </dialog>
  )
}
