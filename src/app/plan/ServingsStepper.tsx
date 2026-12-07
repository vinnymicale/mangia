'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Minus, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { PoolItem } from '@/lib/db/plan'

/** How long to sit on a flurry of clicks before sending the last one. */
const DEBOUNCE_MS = 300

/**
 * Which sources let the cook set the number, and which state it as a fact.
 *
 * A Hungryroot meal is one packaged portion per unit, so its count is not an
 * opinion -- it is what arrived in the box. A recipe the cook typed, or one
 * from Mangia's own library, is theirs to set. A read-only badge whose value
 * is missing still gets a stepper: better to be asked than to show nothing.
 */
function editable(item: PoolItem): boolean {
  if (item.source !== 'hungryroot') return true
  // The import could not work out the count, so the cook has to say.
  return item.servings === null
}

/**
 * The servings control on a row of the week's list.
 *
 * Edits this week's plan only, never the recipe behind it: the same dish can
 * feed two people this week and four the next without rewriting the library.
 */
export default function ServingsStepper({ item }: { item: PoolItem }) {
  const router = useRouter()
  // The number on screen leads the server, so a run of clicks counts up
  // without waiting for a round trip each time.
  const [value, setValue] = useState<number | null>(item.servings)
  const [, startTransition] = useTransition()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef<number | null>(item.servings)

  // The server is the authority once a refresh lands: adopt what it says
  // unless a send is still pending, which would stamp on the newer local value.
  useEffect(() => {
    if (timer.current !== null) return
    setValue(item.servings)
    latest.current = item.servings
  }, [item.servings])

  useEffect(() => {
    return () => {
      if (timer.current !== null) clearTimeout(timer.current)
    }
  }, [])

  function commit(next: number | null) {
    setValue(next)
    latest.current = next
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      void fetch(`/api/plan/items/${item.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ servings: latest.current }),
      }).then((response) => {
        // A refresh re-reads servingsUsed, which is what moves the row under
        // the "All planned" rule.
        if (response.ok) startTransition(() => router.refresh())
      })
    }, DEBOUNCE_MS)
  }

  if (!editable(item)) {
    return (
      <span className="rounded-[5px] border border-(--color-border) px-1.5 py-0.5 text-[11px] text-(--color-ink-2)">
        {item.servings} {item.servings === 1 ? 'serving' : 'servings'}
      </span>
    )
  }

  // Pressing + on an untracked item starts tracking at one.
  const shown = value ?? null
  const label = `Servings for ${item.name}`

  return (
    <span className="inline-flex items-center gap-0.5" role="group" aria-label={label}>
      <button
        type="button"
        className={cn(
          'cursor-pointer rounded-[5px] p-0.5 text-(--color-ink-2) transition-colors',
          'hover:bg-(--color-surface-hi) hover:text-(--color-ink)',
          'disabled:cursor-not-allowed disabled:opacity-40',
        )}
        aria-label={`One fewer serving of ${item.name}`}
        // Minimum one: zero servings is what Remove is for.
        disabled={shown === null || shown <= 1}
        onClick={() => commit(shown === null ? null : shown - 1)}
      >
        <Minus size={13} aria-hidden />
      </button>
      <span className="min-w-[1.25rem] text-center text-[12px] text-(--color-ink)">
        {shown ?? '—'}
      </span>
      <button
        type="button"
        className={cn(
          'cursor-pointer rounded-[5px] p-0.5 text-(--color-ink-2) transition-colors',
          'hover:bg-(--color-surface-hi) hover:text-(--color-ink)',
        )}
        aria-label={`One more serving of ${item.name}`}
        onClick={() => commit(shown === null ? 1 : shown + 1)}
      >
        <Plus size={13} aria-hidden />
      </button>
    </span>
  )
}
