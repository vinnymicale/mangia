'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronUp } from 'lucide-react'
import { button, card } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { WeekRecipe } from '@/lib/db/plan'
import RemoveButton from '../RemoveButton'

/**
 * The running tally. Beside the page on a wide screen; on a phone a bar along
 * the bottom that opens, so the count is in view while scrolling either way.
 */
export default function YourWeek({
  week,
  target,
  listId,
  picks,
}: {
  week: string
  target: number
  /** The list this week already has. */
  listId: string | null
  picks: WeekRecipe[]
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  // Typed entries with no recipe behind them are shown, since they are part of
  // the week, but there is nothing to count or shop for.
  const recipes = picks.filter((pick) => pick.recipeId !== null || pick.kind === 'recipe')
  // An emptied week can still update the list it has, to take its lines off.
  const nothingToDo = listId === null && picks.every((pick) => pick.recipeId === null)
  const action = listId === null ? 'Make shopping list' : 'Update shopping list'

  async function makeList() {
    setBusy(true)
    setFailed(false)
    try {
      const response = await fetch(`/api/plan/weeks/${week}/list`, { method: 'POST' })
      if (!response.ok) throw new Error()
      const { id } = (await response.json()) as { id: string }
      router.push(`/lists/${id}`)
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  return (
    <aside
      aria-label="Your week"
      className={cn(
        card,
        'z-20 lg:sticky lg:top-[calc(var(--nav-h)+1.25rem)] lg:w-80 lg:shrink-0 lg:self-start',
        'max-lg:sticky max-lg:bottom-3 max-lg:shadow-(--shadow-card-hover)',
      )}
    >
      <div className="flex items-center gap-3 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px] font-semibold max-lg:hidden">Your week</h2>
          <p className="tnum text-sm whitespace-nowrap text-(--color-ink-2)" role="status">
            {recipes.length} of {target} picked
          </p>
        </div>
        <button
          type="button"
          className={cn(button({ variant: 'ghost', size: 'sm' }), 'lg:hidden')}
          aria-expanded={open}
          aria-label={open ? 'Hide picks' : 'Show picks'}
          onClick={() => setOpen((was) => !was)}
        >
          <ChevronUp className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
        <button
          type="button"
          className={cn(button({ size: 'sm' }), 'lg:hidden')}
          disabled={busy || nothingToDo}
          onClick={() => void makeList()}
        >
          {action}
        </button>
      </div>

      <div className={cn('border-t border-(--color-border)', !open && 'max-lg:hidden')}>
        {picks.length === 0 ? (
          <p className="px-5 py-4 text-[13px] text-(--color-ink-2)">
            Nothing yet. Add a suggestion, or anything from your recipes.
          </p>
        ) : (
          <ul className="max-h-[50vh] divide-y divide-(--color-border) overflow-y-auto">
            {picks.map((pick) => (
              <li key={pick.itemId} className="flex items-center gap-2 py-2 pr-2 pl-5">
                <div className="min-w-0 flex-1 text-sm">
                  {pick.name}
                  {pick.recipeId === null && (
                    <p className="text-[12px] text-(--color-ink-2)">
                      Not in your recipes, so not on the list
                    </p>
                  )}
                </div>
                <RemoveButton endpoint={`/api/plan/items/${pick.itemId}`} name={pick.name} />
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-(--color-border) p-5 max-lg:hidden">
          <button
            type="button"
            className={cn(button(), 'w-full')}
            disabled={busy || nothingToDo}
            onClick={() => void makeList()}
          >
            {action}
          </button>
          {listId !== null && (
            <Link
              className="mt-3 block text-center text-[13px] underline underline-offset-2"
              href={`/lists/${listId}`}
            >
              Open the list as it is
            </Link>
          )}
        </div>
      </div>
      {failed && (
        <p className="px-5 pb-4 text-[13px] text-(--color-alert)" role="alert">
          Could not make the list.
        </p>
      )}
    </aside>
  )
}
