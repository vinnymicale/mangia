'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { button, card } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { FlyerPairView } from '@/lib/flyer/flyer-shared'

type Answer = 'yes' | 'no' | null

const rows = 'split-rows xl:grid-cols-2'

/**
 * Which products are which ingredients. Questions first, since those are what
 * the cook is here for; then what already counts as on sale, where a wrong
 * match can be struck out; then past answers, which can be taken back.
 */
export default function MatchReview({ pairs }: { pairs: FlyerPairView[] }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const keyOf = (pair: FlyerPairView) => `${pair.externalId}:${pair.ingredientId}`

  async function answer(pair: FlyerPairView, verdict: Answer) {
    setError(null)
    setBusy(keyOf(pair))
    const { externalId, ingredientId } = pair
    try {
      const response = await fetch('/api/flyers/matches', {
        method: verdict === null ? 'DELETE' : 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ externalId, ingredientId, ...(verdict && { verdict }) }),
      })
      if (!response.ok) throw new Error()
      startTransition(() => router.refresh())
    } catch {
      setError('Could not save that answer.')
    } finally {
      setBusy(null)
    }
  }

  const open = pairs.filter((pair) => pair.verdict === 'maybe')
  const onSale = pairs.filter((pair) => pair.verdict === 'yes')
  const answered = pairs.filter((pair) => pair.decidedBy !== 'rules')

  function row(pair: FlyerPairView, actions: { label: string; verdict: Answer }[], note?: string) {
    return (
      <li key={keyOf(pair)} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3">
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-sm font-semibold">{pair.ingredient}</p>
          <p className="text-[13px] text-(--color-ink-2)">
            {pair.product}, {pair.sale}
            {note && ` · ${note}`}
          </p>
          {pair.description && (
            <p className="text-[12px] text-(--color-ink-2)">{pair.description}</p>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          {actions.map(({ label, verdict }) => (
            <button
              key={label}
              className={button({ variant: verdict === null ? 'ghost' : 'secondary', size: 'sm' })}
              type="button"
              aria-label={`${label}: ${pair.ingredient}, ${pair.product}`}
              disabled={pending || busy !== null}
              onClick={() => void answer(pair, verdict)}
            >
              {label}
            </button>
          ))}
        </div>
      </li>
    )
  }

  return (
    <div className="space-y-5">
      {error && (
        <p className="text-[13px] text-(--color-alert)" role="alert">
          {error}
        </p>
      )}

      {open.length > 0 && (
        <section className={cn(card, 'overflow-hidden py-1.5')} aria-labelledby="match-open">
          <h2 className="px-6 pt-4 text-[17px] font-semibold" id="match-open">
            Same thing? ({open.length})
          </h2>
          <p className="px-6 pt-1 pb-2 text-[13px] text-(--color-ink-2)">
            Your recipes use the first; the flyer has the second. Each answer is remembered.
          </p>
          <ul className={rows}>
            {open.map((pair) =>
              row(pair, [{ label: 'Yes', verdict: 'yes' }, { label: 'No', verdict: 'no' }]),
            )}
          </ul>
        </section>
      )}

      <section className={cn(card, 'overflow-hidden py-1.5')} aria-labelledby="match-sale">
        <h2 className="px-6 pt-4 pb-2 text-[17px] font-semibold" id="match-sale">
          On sale for your recipes ({onSale.length})
        </h2>
        {onSale.length === 0 ? (
          <p className="px-6 pb-4 text-[13px] text-(--color-ink-2)">
            Nothing your recipes use is on sale.
          </p>
        ) : (
          <ul className={rows}>
            {onSale.map((pair) => row(pair, [{ label: 'Wrong match', verdict: 'no' }]))}
          </ul>
        )}
      </section>

      {answered.length > 0 && (
        <details className={cn(card, 'overflow-hidden py-1.5')}>
          <summary className="cursor-pointer px-6 py-3 text-[15px] font-semibold">
            Past answers ({answered.length})
          </summary>
          <ul className={rows}>
            {answered.map((pair) =>
              row(
                pair,
                [{ label: 'Undo', verdict: null }],
                `${pair.decidedBy === 'cook' ? 'You' : 'The AI'} said ${pair.verdict}`,
              ),
            )}
          </ul>
        </details>
      )}
    </div>
  )
}
