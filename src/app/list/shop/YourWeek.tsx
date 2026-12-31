'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronUp } from 'lucide-react'
import { button, card } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { WeekRecipe } from '@/lib/db/plan'
import type { WeekSide } from '@/lib/db/shoppingList'
import PickRow from './PickRow'
import type { BrowseRecipe } from './RecipeBrowser'
import type { PickOption } from './SwapChoices'

/**
 * The running tally. Beside the page on a wide screen; on a phone a bar along
 * the bottom that opens, so the count is in view while scrolling either way.
 */
export default function YourWeek({
  week,
  picks,
  sides,
  options,
  library,
}: {
  week: string
  picks: WeekRecipe[]
  /** Quick adds that go with them, to be shopped for. */
  sides: WeekSide[]
  /** What could take a pick's place, best first. */
  options: PickOption[]
  /** Every recipe, to search for one that was not suggested. */
  library: BrowseRecipe[]
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  // Typed entries with no recipe behind them are shown, since they are part of
  // the week, but there is nothing to count or shop for.
  const recipes = picks.filter((pick) => pick.recipeId !== null || pick.kind === 'recipe')
  const fresh =
    picks.filter((pick) => pick.recipeId !== null && !pick.listed).length +
    sides.filter((side) => side.fresh > 0).length
  const someListed = picks.some((pick) => pick.listed)

  async function addToList() {
    setBusy(true)
    setFailed(false)
    try {
      const response = await fetch(`/api/plan/weeks/${week}/list`, { method: 'POST' })
      if (!response.ok) throw new Error()
      router.push('/list')
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  // Once everything is on it, the next step is to go and look at it.
  const listAction = (className: string) =>
    fresh === 0 && someListed ? (
      <Link href="/list" className={className}>
        Open shopping list
      </Link>
    ) : (
      <button
        type="button"
        className={className}
        disabled={busy || fresh === 0}
        onClick={() => void addToList()}
      >
        {someListed ? `Add ${fresh} more to list` : 'Add to shopping list'}
      </button>
    )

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
            {recipes.length} {recipes.length === 1 ? 'recipe' : 'recipes'} picked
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
        {listAction(cn(button({ size: 'sm' }), 'lg:hidden'))}
      </div>

      <div className={cn('border-t border-(--color-border)', !open && 'max-lg:hidden')}>
        {picks.length === 0 ? (
          <p className="px-5 py-4 text-[13px] text-(--color-ink-2)">
            Nothing yet. Add a suggestion, or anything from your recipes.
          </p>
        ) : (
          <ul className="max-h-[50vh] divide-y divide-(--color-border) overflow-y-auto">
            {picks.map((pick) => (
              <PickRow
                key={pick.itemId}
                pick={pick}
                others={picks.filter((other) => other !== pick)}
                options={options}
                library={library}
              />
            ))}
          </ul>
        )}
        {[
          { title: 'Quick adds', group: sides.filter((side) => !side.snack) },
          { title: 'Snacks', group: sides.filter((side) => side.snack) },
        ].filter(({ group }) => group.length > 0).map(({ title, group }) => (
          <div key={title} className="border-t border-(--color-border) px-5 py-4 text-[13px]">
            <h3 className="font-semibold">{title}</h3>
            <ul aria-label={title} className="mt-1 max-h-48 space-y-0.5 overflow-y-auto text-(--color-ink-2)">
              {group.map((side) => (
                <li key={side.name} className="flex justify-between gap-3">
                  <span>{side.name}</span>
                  <span className="tnum shrink-0">×{side.servings}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="border-t border-(--color-border) p-5 max-lg:hidden">
          {listAction(cn(button(), 'w-full'))}
        </div>
      </div>
      {failed && (
        <p className="px-5 pb-4 text-[13px] text-(--color-alert)" role="alert">
          Could not add these to the list.
        </p>
      )}
    </aside>
  )
}
