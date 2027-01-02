'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { Swap } from '@/lib/plan/suggest'
import Dialog, { RecipeChoice } from '../Dialog'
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
  const [pending, startTransition] = useTransition()

  function choose(to: string) {
    startTransition(() =>
      router.replace(shopHref(week, [...swaps, { from: recipe.id, to }]), { scroll: false }),
    )
  }

  return (
    <Dialog
      trigger="Swap"
      triggerLabel={`Swap ${recipe.title}`}
      title={`Instead of ${recipe.title}`}
      disabled={pending}
    >
      {(close) =>
        alternatives.map((item) => (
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
                <RecipeChoice
                  key={other.id}
                  recipe={other}
                  action="Swap in"
                  onChoose={() => {
                    close()
                    choose(other.id)
                  }}
                />
              ))}
            </ul>
          </section>
        ))
      }
    </Dialog>
  )
}
