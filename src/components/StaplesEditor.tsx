'use client'

import { useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { button, field } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { StapleKind } from '@/lib/db/staples'

export interface StapleRow {
  id: string
  name: string
  kind: StapleKind
}

/** Told apart because they are used differently, though both stay off the list. */
const KINDS: { kind: StapleKind; title: string }[] = [
  { kind: 'seasoning', title: 'Seasonings and oils' },
  { kind: 'food', title: 'Foods to cook with' },
]

export function StaplesEditor({
  initial,
  suggested = [],
}: {
  initial: StapleRow[]
  /** Oils and seasonings the recipes use that are not staples yet. */
  suggested?: string[]
}) {
  const [rows, setRows] = useState(initial)
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')

  // The list runs long once a kitchen is described properly, so filtering is
  // how you find a staple rather than scrolling for it.
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (needle === '') return rows
    return rows.filter((row) => row.name.includes(needle))
  }, [rows, query])

  const offers = suggested.filter((name) => !rows.some((row) => row.name === name))

  async function add() {
    const name = draft.trim()
    if (name === '') return
    setDraft('')
    await addNamed(name)
  }

  async function addNamed(name: string) {
    const response = await fetch('/api/staples', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    })
    const staple: StapleRow = await response.json()
    setRows((current) =>
      current.some((row) => row.id === staple.id)
        ? current
        : [...current, staple].sort((a, b) => a.name.localeCompare(b.name)),
    )
  }

  async function remove(id: string) {
    setRows((current) => current.filter((row) => row.id !== id))
    await fetch('/api/staples', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    })
  }

  return (
    <div className="space-y-7">
      {/* Add and filter share the top row, as in the mockup: both are ways of
          getting to a single staple, and neither deserves its own block. */}
      <div className="flex flex-wrap gap-2.5">
        <input
          aria-label="Add a staple"
          placeholder="Add a staple, e.g. olive oil"
          className={cn(field, 'min-w-0 flex-1')}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void add()
            }
          }}
        />
        <button
          type="button"
          onClick={() => void add()}
          className={button({ variant: 'primary' })}
        >
          Add
        </button>
      </div>

      {offers.length > 0 && (
        <div>
          <p className="mb-2 text-[13px] text-(--color-ink-2)">Your recipes use these. Always have them?</p>
          <ul className="flex flex-wrap gap-2">
            {offers.map((name) => (
              <li key={name}>
                <button
                  type="button"
                  aria-label={`Add ${name}`}
                  className={button({ variant: 'secondary', size: 'sm' })}
                  onClick={() => void addNamed(name)}
                >
                  <Plus className="size-3.5" aria-hidden />
                  {name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {rows.length > 8 && (
        <input
          type="search"
          aria-label="Filter staples"
          placeholder="Filter staples"
          className={cn(field, 'max-w-xs')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      )}

      {visible.length === 0 ? (
        <p className="text-sm text-(--color-ink-2)">
          {rows.length === 0
            ? 'No staples yet. Add the things you always have on hand.'
            : `Nothing matches \u201C${query.trim()}\u201D.`}
        </p>
      ) : (
        KINDS.map(({ kind, title }) => ({ title, group: visible.filter((row) => row.kind === kind) }))
          .filter(({ group }) => group.length > 0)
          .map(({ title, group }) => (
            <section key={title} aria-label={title}>
              <h2 className="mb-2 text-[17px] font-semibold">{title}</h2>
              <ul className="border-t border-(--color-border) sm:columns-2 sm:gap-x-10 min-[112rem]:columns-3">
                {group.map((row) => (
                  <li
                    key={row.id}
                    className="flex break-inside-avoid items-center gap-3 border-b border-(--color-border) py-2.5"
                  >
                    <span className="flex-1 text-sm">{row.name}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${row.name}`}
                      onClick={() => void remove(row.id)}
                      className="shrink-0 rounded-full p-1 text-(--color-ink-2) transition-colors hover:text-(--color-alert)"
                    >
                      <X className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
      )}
    </div>
  )
}
