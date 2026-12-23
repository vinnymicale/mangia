import Link from 'next/link'
import { ChefHat } from 'lucide-react'
import { button, card } from '@/components/ui'
import type { TonightEntry } from '@/lib/db/plan'
import { cn } from '@/lib/utils'

/** What the plan says is for dinner, with the way into cooking it. */
export function TonightCard({ entries }: { entries: TonightEntry[] }) {
  if (entries.length === 0) return null
  return (
    <section aria-labelledby="tonight" className={cn(card, 'mb-8 px-5 py-4')}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="tonight" className="eyebrow">
          Tonight
        </h2>
        <Link href="/plan" className="text-[13px] text-(--color-ink-2) underline underline-offset-2 hover:text-(--color-accent)">
          Open plan
        </Link>
      </div>
      <ul className="mt-1.5 divide-y divide-(--color-border)">
        {entries.map(({ name, recipeHref, members }) => (
          <li key={`${name}:${members.join()}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
            <div className="min-w-0 flex-1">
              {recipeHref === null ? (
                <span className="font-serif text-xl font-bold italic">{name}</span>
              ) : (
                <Link href={recipeHref} className="font-serif text-xl font-bold italic hover:text-(--color-accent)">
                  {name}
                </Link>
              )}
              {members.length > 0 && (
                <p className="text-[13px] text-(--color-ink-2)">For {members.join(', ')}</p>
              )}
            </div>
            {recipeHref !== null && (
              <Link
                href={recipeHref.replace(/(\?|$)/, '/cook$1')}
                aria-label={`Cook ${name}`}
                className={button({ size: 'sm' })}
              >
                <ChefHat className="size-4" aria-hidden />
                Cook
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
