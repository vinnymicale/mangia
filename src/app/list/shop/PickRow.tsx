'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import RemoveButton from '@/app/plan/RemoveButton'
import { button } from '@/components/ui'
import type { WeekRecipe } from '@/lib/db/plan'
import { formatTimes } from '@/lib/scale'
import Dialog, { RecipeChoice } from './Dialog'

export interface PickOption {
  id: string
  title: string
  facts: string
}

const heading = 'bg-(--color-surface-hi) px-6 py-2 text-[13px] font-semibold'

/** One recipe in the week, and the ways to change your mind about it. */
export default function PickRow({
  pick,
  others,
  options,
}: {
  pick: WeekRecipe
  /** The rest of the week, any of which could be made twice over instead. */
  others: WeekRecipe[]
  /** Recipes that could take its place, best first. */
  options: PickOption[]
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [busy, startTransition] = useTransition()

  function send(path: string, method: string, body: object) {
    setError(null)
    startTransition(async () => {
      const response = await fetch(`/api/plan/items/${pick.itemId}${path}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => null)
      if (response?.ok) {
        router.refresh()
        return
      }
      const answer = (await response?.json().catch(() => null)) as { error?: string } | null
      setError(answer?.error ?? 'Could not change that.')
    })
  }

  const doubled = pick.nights > 1
  const canDouble = (other: WeekRecipe) => other.changeable && other.recipeServings !== null
  const leftovers = others.filter(canDouble)

  return (
    <li className="py-2 pr-2 pl-5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 pt-1 text-sm">
          {pick.name}
          {pick.recipeId !== null && pick.times !== 1 && ` ×${formatTimes(pick.times)}`}
          {doubled && (
            <p className="text-[12px] text-(--color-ink-2)">
              Cook once, eat {pick.nights === 2 ? 'twice' : `${pick.nights} times`}
            </p>
          )}
          {pick.extra > 0 && pick.servings !== null && (
            <p className="text-[12px] text-(--color-ink-2)">
              Makes {pick.servings} instead of {pick.servings - pick.extra}, for bigger portions
            </p>
          )}
          {pick.recipeId === null && (
            <p className="text-[12px] text-(--color-ink-2)">Not in your recipes, so not on the list</p>
          )}
          {pick.listed && <p className="text-[12px] text-(--color-ink-2)">On the shopping list</p>}
        </div>
        <RemoveButton endpoint={`/api/plan/items/${pick.itemId}`} name={pick.name} />
      </div>
      {pick.changeable && (
        <div className="-ml-2.5 flex flex-wrap items-center">
          <Dialog
            trigger="Swap"
            triggerLabel={`Swap ${pick.name} in your week`}
            title={`Instead of ${pick.name}`}
            disabled={busy}
          >
            {(close) => (
              <>
                {leftovers.length > 0 && (
                  <section aria-label="Leftovers" className="border-t border-(--color-border)">
                    <h3 className={heading}>
                      Leftovers
                      <span className="font-normal text-(--color-ink-2)">
                        {' '}
                        Drop it, and make more of another
                      </span>
                    </h3>
                    <ul className="divide-y divide-(--color-border)">
                      {leftovers.map((other) => (
                        <RecipeChoice
                          key={other.itemId}
                          recipe={{ id: other.recipeId!, title: other.name, facts: '' }}
                          action="Make more"
                          onChoose={() => {
                            close()
                            send('/leftovers', 'POST', { fromItemId: other.itemId })
                          }}
                        />
                      ))}
                    </ul>
                  </section>
                )}
                <section aria-label="Another recipe" className="border-t border-(--color-border)">
                  <h3 className={heading}>Another recipe</h3>
                  {options.length === 0 ? (
                    <p className="px-6 py-3 text-sm text-(--color-ink-2)">Nothing else to suggest.</p>
                  ) : (
                    <ul className="divide-y divide-(--color-border)">
                      {options.map((option) => (
                        <RecipeChoice
                          key={option.id}
                          recipe={option}
                          action="Swap in"
                          onChoose={() => {
                            close()
                            send('/swap', 'POST', { recipeId: option.id })
                          }}
                        />
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
          </Dialog>
          {canDouble(pick) && (
            <button
              type="button"
              className={button({ variant: 'ghost', size: 'sm' })}
              aria-label={doubled ? `Make ${pick.name} once` : `Double ${pick.name}`}
              disabled={busy}
              onClick={() =>
                send('', 'PATCH', { servings: pick.recipeServings! * (doubled ? 1 : 2) + pick.extra })
              }
            >
              {doubled ? 'Make once' : 'Double'}
            </button>
          )}
        </div>
      )}
      {error !== null && (
        <p className="text-[12px] text-(--color-alert)" role="alert">
          {error}
        </p>
      )}
    </li>
  )
}
