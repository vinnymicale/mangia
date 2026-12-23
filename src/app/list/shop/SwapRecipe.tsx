'use client'

import { useId, useRef, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { X } from 'lucide-react'
import { button, card } from '@/components/ui'
import type { Swap } from '@/lib/plan/suggest'
import { cn } from '@/lib/utils'
import { shopHref } from './swaps'

/**
 * Trades a suggestion for another recipe that uses the same thing on sale. The
 * choice goes in the address, and the server puts it in the old one's place.
 */
export default function SwapRecipe({
  week,
  swaps,
  recipe,
  alternatives,
}: {
  week: string
  /** Those already made, which this one is added to. */
  swaps: Swap[]
  recipe: { id: string; title: string }
  alternatives: {
    product: string
    ingredient: string
    sale: string
    recipes: { id: string; title: string; facts: string }[]
  }[]
}) {
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const [pending, startTransition] = useTransition()

  function choose(to: string) {
    dialog.current?.close()
    startTransition(() =>
      router.replace(shopHref(week, [...swaps, { from: recipe.id, to }]), { scroll: false }),
    )
  }

  return (
    <>
      <button
        type="button"
        className={button({ variant: 'ghost', size: 'sm' })}
        aria-label={`Swap ${recipe.title}`}
        aria-haspopup="dialog"
        disabled={pending}
        onClick={() => dialog.current?.showModal()}
      >
        Swap
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={headingId}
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
        <div className="pt-5">
          <div className="flex items-start gap-3 pr-4 pb-4 pl-6">
            <h2 id={headingId} className="min-w-0 flex-1 text-xl font-bold">
              Instead of {recipe.title}
            </h2>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label="Close"
              className={cn(button({ variant: 'ghost', size: 'sm' }), 'px-2')}
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          {alternatives.map((item) => (
            <section
              key={item.product}
              aria-label={`With ${item.ingredient}`}
              className="border-t border-(--color-border)"
            >
              <h3 className="bg-(--color-surface-hi) px-6 py-2 text-[13px] font-semibold">
                With {item.ingredient}
                <span className="tnum font-normal text-(--color-ink-2)"> {item.sale}</span>
              </h3>
              <ul className="divide-y divide-(--color-border)">
                {item.recipes.map((other) => (
                  <li key={other.id} className="flex items-center gap-3 py-2.5 pr-4 pl-6">
                    <div className="min-w-0 flex-1">
                      {/* In a new tab, so a look at the recipe does not lose the choice. */}
                      <a
                        href={`/recipes/${other.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-medium hover:text-(--color-accent)"
                      >
                        {other.title}
                      </a>
                      {other.facts !== '' && (
                        <p className="tnum text-[12px] text-(--color-ink-2)">{other.facts}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      className={button({ variant: 'secondary', size: 'sm' })}
                      aria-label={`Swap in ${other.title}`}
                      onClick={() => choose(other.id)}
                    >
                      Swap in
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </dialog>
    </>
  )
}
