'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, ListPlus } from 'lucide-react'
import { button } from '@/components/ui'
import { cn } from '@/lib/utils'

/**
 * Puts a recipe's ingredients on the shopping list in one tap, then becomes
 * the way to the list. Taking a recipe off is done there, not by a second tap
 * here, which is too easily an accident.
 */
export function AddToList({
  recipe,
  onList: listed,
  compact = false,
}: {
  recipe: { id: string; title: string }
  onList: boolean
  /** The small version, for a recipe card or a row. */
  compact?: boolean
}) {
  const router = useRouter()
  const [onList, setOnList] = useState(listed)
  const [seen, setSeen] = useState(listed)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  // The server's word wins whenever it changes, such as after a removal.
  if (seen !== listed) {
    setSeen(listed)
    setOnList(listed)
  }

  async function add() {
    setBusy(true)
    setProblem(null)
    try {
      const response = await fetch('/api/list/recipes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipeId: recipe.id }),
      })
      if (!response.ok) throw new Error()
      const { result } = (await response.json()) as { result: 'added' | 'already' | 'nothing' }
      if (result === 'nothing') {
        setProblem('All staples')
        return
      }
      setOnList(true)
      startTransition(() => router.refresh())
    } catch {
      setProblem('Try again')
    } finally {
      setBusy(false)
    }
  }

  const look = (variant: 'ghost' | 'secondary') =>
    compact
      ? cn(button({ variant: 'ghost', size: 'sm' }), 'gap-1.5 px-2.5 text-xs whitespace-nowrap text-(--color-accent)')
      : button({ variant, size: 'lg' })

  if (onList) {
    return (
      <Link
        href="/list"
        aria-label={compact ? `${recipe.title} is on the shopping list` : undefined}
        className={cn(look('secondary'), 'text-(--color-accent)')}
      >
        <Check className="size-4" aria-hidden />
        On the list
      </Link>
    )
  }
  return (
    <button
      type="button"
      aria-label={compact ? `Add ${recipe.title} to the shopping list` : undefined}
      disabled={busy}
      onClick={() => void add()}
      className={look('secondary')}
    >
      <ListPlus className="size-4" aria-hidden />
      <span aria-live="polite">{problem ?? 'Add to list'}</span>
    </button>
  )
}
