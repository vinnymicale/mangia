'use client'

import { useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, ListPlus, Minus, Plus } from 'lucide-react'
import { button } from '@/components/ui'
import { MAX_TIMES, formatTimes } from '@/lib/scale'
import { cn } from '@/lib/utils'

/**
 * Puts a recipe's ingredients on the shopping list in one tap, then becomes
 * the way to the list, with a count for cooking it more than once. The count
 * stops at one: taking a recipe off is done on the list, not by a second tap
 * here, which is too easily an accident.
 */
export function AddToList({
  recipe,
  onList: listed,
  want,
  compact = false,
}: {
  recipe: { id: string; title: string }
  /** How many times over it is on the list; 0 when it is not. */
  onList: number
  /** How many times over the page shows it, when that is not as written. */
  want?: number
  /** The small version, for a recipe card or a row. */
  compact?: boolean
}) {
  const router = useRouter()
  const [times, setTimes] = useState(listed)
  const [seen, setSeen] = useState(listed)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [, startTransition] = useTransition()
  // What was last asked for, and whether a request is out. A run of taps sends
  // one request at a time and skips to the latest number.
  const wanted = useRef(listed)
  const sending = useRef(false)

  // The server's word wins whenever it changes, such as after a removal, but
  // not over a number still on its way there.
  if (seen !== listed) {
    setSeen(listed)
    if (!busy) setTimes(listed)
  }

  async function add() {
    setBusy(true)
    setProblem(null)
    try {
      const response = await fetch('/api/list/recipes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipeId: recipe.id, times: want ?? 1 }),
      })
      if (!response.ok) throw new Error()
      const { result } = (await response.json()) as { result: 'added' | 'already' | 'nothing' }
      if (result === 'nothing') {
        setProblem('All staples')
        return
      }
      setTimes(result === 'added' ? (want ?? 1) : 1)
      startTransition(() => router.refresh())
    } catch {
      setProblem('Try again')
    } finally {
      setBusy(false)
    }
  }

  async function change(next: number) {
    setTimes(next)
    setProblem(null)
    wanted.current = next
    if (sending.current) return
    sending.current = true
    setBusy(true)
    try {
      let sent: number
      let saved: number
      do {
        sent = wanted.current
        const response = await fetch('/api/list/recipes', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ recipeId: recipe.id, times: sent }),
        })
        if (!response.ok) throw new Error()
        saved = ((await response.json()) as { times: number }).times
      } while (wanted.current !== sent)
      setTimes(saved)
    } catch {
      setTimes(listed)
      setProblem('Try again')
    } finally {
      sending.current = false
      setBusy(false)
      startTransition(() => router.refresh())
    }
  }

  const look = compact
    ? cn(button({ variant: 'ghost', size: 'sm' }), 'gap-1.5 px-2.5 text-xs whitespace-nowrap text-(--color-accent)')
    : button({ variant: 'secondary', size: 'lg' })

  if (times > 0) {
    const step = cn(
      'flex cursor-pointer items-center justify-center rounded-[5px] text-(--color-ink-2) transition-colors',
      'hover:bg-(--color-surface-hi) hover:text-(--color-ink) disabled:cursor-not-allowed disabled:opacity-40',
      compact ? 'size-7' : 'size-9',
    )
    return (
      <span className={cn('inline-flex flex-wrap items-center', compact ? 'gap-0.5' : 'gap-1.5')}>
        <Link
          href="/list"
          aria-label={compact ? `${recipe.title} is on the shopping list` : undefined}
          className={cn(look, 'text-(--color-accent)', compact && 'px-1.5')}
        >
          <Check className={compact ? 'size-3.5' : 'size-4'} aria-hidden />
          <span aria-live="polite">{problem ?? 'On the list'}</span>
        </Link>
        <span
          role="group"
          aria-label={`Times to make ${recipe.title}`}
          title="How many times over to shop for this recipe"
          className="inline-flex items-center"
        >
          <button
            type="button"
            aria-label={`Make ${recipe.title} one time fewer`}
            disabled={times <= 1}
            onClick={() => void change(Math.ceil(times) - 1)}
            className={step}
          >
            <Minus className="size-3.5" aria-hidden />
          </button>
          <span
            aria-live="polite"
            className={cn(
              'tnum min-w-[1.75em] text-center font-semibold text-(--color-ink)',
              compact ? 'text-xs' : 'text-sm',
            )}
          >
            {formatTimes(times)}×
          </span>
          <button
            type="button"
            aria-label={`Make ${recipe.title} one more time`}
            disabled={times >= MAX_TIMES}
            onClick={() => void change(Math.min(MAX_TIMES, Math.floor(times) + 1))}
            className={step}
          >
            <Plus className="size-3.5" aria-hidden />
          </button>
        </span>
        {want !== undefined && formatTimes(want) !== formatTimes(times) && (
          <button
            type="button"
            onClick={() => void change(want)}
            className="cursor-pointer text-sm font-medium text-(--color-accent) underline underline-offset-2"
          >
            Change to {formatTimes(want)}×
          </button>
        )}
      </span>
    )
  }
  return (
    <button
      type="button"
      aria-label={compact ? `Add ${recipe.title} to the shopping list` : undefined}
      disabled={busy}
      onClick={() => void add()}
      className={look}
    >
      <ListPlus className="size-4" aria-hidden />
      <span aria-live="polite">{problem ?? 'Add to list'}</span>
    </button>
  )
}
