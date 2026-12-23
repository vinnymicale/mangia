'use client'

import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { AddToList } from '@/components/AddToList'
import { button, card } from '@/components/ui'
import type { FlyerDealView } from '@/lib/flyer/flyer-shared'
import { cn, formatMinutes } from '@/lib/utils'

/** The recipes that use something on sale. Open for as long as it is rendered. */
export default function DealRecipes({
  deal,
  recipesListed,
  onClose,
}: {
  deal: FlyerDealView
  /** How many times over each recipe on the list is wanted, by id. */
  recipesListed: Record<string, number>
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      aria-labelledby="deal-recipes"
      onClose={onClose}
      // A click that lands on the dialog itself, not its content, is a click
      // on the backdrop.
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close()
      }}
      className={cn(
        card,
        'm-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-xl overflow-y-auto p-0 text-(--color-ink)',
        'backdrop:bg-(--color-ink)/40',
      )}
    >
      <div className="py-5">
        <div className="flex items-start gap-3 px-6 pb-3">
          <div className="min-w-0 flex-1">
            <h2 id="deal-recipes" className="text-xl font-bold">
              Recipes with {deal.ingredient}
            </h2>
            <p className="mt-1 text-[13px] text-(--color-ink-2)">
              Adding one puts all its ingredients on your list, without your staples.
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label="Close"
            className={cn(button({ variant: 'ghost', size: 'sm' }), 'px-2')}
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <ul className="divide-y divide-(--color-border) border-t border-(--color-border)">
          {deal.recipes.map((recipe) => (
            <li key={recipe.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 pr-3.5 pl-6">
              <div className="min-w-0 flex-1 basis-40">
                {/* In a new tab, so a look at the recipe does not lose the flyer. */}
                <a
                  href={`/recipes/${recipe.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-medium hover:text-(--color-accent)"
                >
                  {recipe.title}
                </a>
                {recipe.minutes > 0 && (
                  <p className="tnum text-xs text-(--color-ink-2)">{formatMinutes(recipe.minutes)}</p>
                )}
              </div>
              <AddToList recipe={recipe} onList={recipesListed[recipe.id] ?? 0} compact />
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  )
}
