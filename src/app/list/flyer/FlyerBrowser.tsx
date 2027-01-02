'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronRight, ExternalLink } from 'lucide-react'
import { button, card, field } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { FlyerDealView, FlyerPairView, FlyerProductView } from '@/lib/flyer/flyer-shared'
import { STORES, type StoreId } from '@/lib/flyer/stores'
import AddItem from './AddItem'
import DealRecipes from './DealRecipes'

type Answer = 'yes' | 'no' | null

const DEALS = 'deals'
const QUESTIONS = 'questions'

const keyOf = (pair: FlyerPairView) => `${pair.externalId}:${pair.ingredientId}`

/**
 * A product's name, leading to its page on the store's site, or a search there,
 * for a picture and the details. In a new tab, so as not to lose the place in the flyer.
 */
function ProductName({ name, url, store }: { name: string; url: string | null; store: StoreId }) {
  if (url === null) return name
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title={`See it on the ${STORES[store].name} site`}
      className="underline decoration-(--color-border-hi) underline-offset-2 hover:text-(--color-accent) hover:decoration-current"
    >
      {name}
      <ExternalLink className="ml-1 inline size-3 align-[-1px]" aria-hidden />
    </a>
  )
}

/** Everything in the flyer, to search, fold away and shop from. */
export default function FlyerBrowser({
  store,
  products,
  deals,
  questions,
  recipesListed,
  showQuestions,
}: {
  store: StoreId
  products: FlyerProductView[]
  deals: FlyerDealView[]
  /** Uncertain matches, and the ones already answered. */
  questions: FlyerPairView[]
  recipesListed: Record<string, number>
  /** Start with the uncertain matches unfolded. */
  showQuestions: boolean
}) {
  const router = useRouter()
  const [query, setQuery] = useState('')
  // Sections folded or unfolded by hand. A search opens whatever it finds, so
  // it has its own, forgotten when the search changes.
  const [folds, setFolds] = useState<Record<string, boolean>>({
    [DEALS]: true,
    [QUESTIONS]: showQuestions,
  })
  const [searchFolds, setSearchFolds] = useState<Record<string, boolean>>({})
  const [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const searching = words.length > 0
  const matches = (...parts: (string | null)[]) => {
    const text = parts.join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  }

  const foundDeals = deals.filter((deal) =>
    matches(deal.ingredient, ...deal.products.flatMap((pair) => [pair.product, pair.description])),
  )
  const foundQuestions = questions.filter((pair) =>
    matches(pair.ingredient, pair.product, pair.description),
  )
  const open = foundQuestions.filter((pair) => pair.verdict === 'maybe')
  const answered = foundQuestions.filter((pair) => pair.decidedBy !== 'rules')

  const departments = new Map<string, FlyerProductView[]>()
  for (const product of products) {
    if (!matches(product.name, product.description)) continue
    departments.set(product.department, [...(departments.get(product.department) ?? []), product])
  }

  const deal = deals.find((other) => other.ingredientId === selected)
  const nothing = foundDeals.length + foundQuestions.length + departments.size === 0

  async function answer({ externalId, ingredientId }: FlyerPairView, verdict: Answer) {
    setError(null)
    setBusy(true)
    try {
      const response = await fetch('/api/flyers/matches', {
        method: verdict === null ? 'DELETE' : 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ store, externalId, ingredientId, ...(verdict && { verdict }) }),
      })
      if (!response.ok) throw new Error()
      startTransition(() => router.refresh())
    } catch {
      setError('Could not save that answer.')
    } finally {
      setBusy(false)
    }
  }

  const answerButton = (pair: FlyerPairView, text: string, verdict: Answer, quiet = false) => (
    <button
      className={cn(
        button({ variant: quiet ? 'ghost' : 'secondary', size: 'sm' }),
        quiet && 'px-1.5 py-0.5 text-xs font-medium underline underline-offset-2',
      )}
      type="button"
      aria-label={`${text}: ${pair.ingredient}, ${pair.product}`}
      disabled={pending || busy}
      onClick={() => void answer(pair, verdict)}
    >
      {text}
    </button>
  )

  function section(key: string, title: string, count: number, body: () => React.ReactNode) {
    const isOpen = searching ? (searchFolds[key] ?? true) : (folds[key] ?? false)
    const setOpen = searching ? setSearchFolds : setFolds
    return (
      <section
        key={key}
        id={key === QUESTIONS ? 'possible-matches' : undefined}
        aria-label={title}
        className={cn(card, 'scroll-mt-20 overflow-hidden')}
      >
        <h2>
          <button
            type="button"
            aria-expanded={isOpen}
            onClick={() => setOpen((current) => ({ ...current, [key]: !isOpen }))}
            className="flex w-full cursor-pointer items-center gap-2.5 px-5 py-3.5 text-left text-[15px] font-semibold hover:bg-(--color-accent-soft)"
          >
            <ChevronRight
              className={cn('size-4 shrink-0 text-(--color-ink-2) transition-transform', isOpen && 'rotate-90')}
              aria-hidden
            />
            {title}
            <span className="tnum text-[13px] font-normal text-(--color-ink-2)">{count}</span>
          </button>
        </h2>
        {isOpen && <div className="border-t border-(--color-border)">{body()}</div>}
      </section>
    )
  }

  const rows = 'split-rows xl:grid-cols-2'

  return (
    <div className="mt-6 space-y-4">
      <input
        type="search"
        aria-label="Search the flyer"
        placeholder="Search the flyer by ingredient or product"
        className={field}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setSearchFolds({})
        }}
      />

      {error && (
        <p className="text-[13px] text-(--color-alert)" role="alert">
          {error}
        </p>
      )}
      {searching && nothing && (
        <p className="text-sm text-(--color-ink-2)">Nothing in the flyer matches that.</p>
      )}

      {(foundDeals.length > 0 || !searching) &&
        section(DEALS, 'On sale for your recipes', foundDeals.length, () =>
          foundDeals.length === 0 ? (
            <p className="px-6 py-4 text-[13px] text-(--color-ink-2)">
              Nothing your recipes use is on sale.
            </p>
          ) : (
            <ul className={rows}>
              {foundDeals.map((row) => (
                <li key={row.ingredientId} className="flex items-start gap-3 py-3 pr-3.5 pl-6">
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => setSelected(row.ingredientId)}
                      className="cursor-pointer text-left text-sm font-semibold hover:text-(--color-accent)"
                    >
                      {row.ingredient}{' '}
                      <span className="text-[13px] font-medium whitespace-nowrap text-(--color-accent) underline underline-offset-2">
                        {row.recipes.length} {row.recipes.length === 1 ? 'recipe' : 'recipes'}
                      </span>
                    </button>
                    <ul>
                      {row.products.map((pair) => (
                        <li key={pair.externalId} className="mt-0.5 text-[13px] text-(--color-ink-2)">
                          <ProductName store={store} name={pair.product} url={pair.url} />,{' '}
                          <span className="tnum font-semibold text-(--color-accent)">{pair.sale}</span>{' '}
                          {answerButton(pair, 'Wrong match', 'no', true)}
                          {pair.description && <span className="block text-xs">{pair.description}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <AddItem name={row.ingredient} onList={row.onList} />
                </li>
              ))}
            </ul>
          ),
        )}

      {[...departments]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([department, items]) =>
          section(`department:${department}`, department, items.length, () => (
            <ul className={rows}>
              {items.map((item) => (
                <li key={item.externalId} className="flex items-center gap-3 py-2 pr-3.5 pl-6">
                  <div className="min-w-0 flex-1 text-sm">
                    <ProductName store={store} name={item.name} url={item.url} />
                    <p className="text-[13px] text-(--color-ink-2)">
                      <span className="tnum font-semibold text-(--color-accent)">{item.sale}</span>
                      {item.description && ` · ${item.description}`}
                    </p>
                  </div>
                  <AddItem name={item.name} onList={item.onList} />
                </li>
              ))}
            </ul>
          )),
        )}

      {foundQuestions.length > 0 &&
        section(QUESTIONS, 'Possible matches', open.length, () => (
          <>
            <p className="px-6 py-3 text-[13px] text-(--color-ink-2)">
              These products might be something your recipes use. Say yes and the sale counts for
              that ingredient. Each answer is remembered.
            </p>
            {open.length > 0 && (
              <ul className={rows}>
                {open.map((pair) => (
                  <li key={keyOf(pair)} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3">
                    <div className="min-w-0 flex-1 basis-56 text-sm">
                      <p>
                        Your recipes use <strong>{pair.ingredient}</strong>. Does{' '}
                        <strong><ProductName store={store} name={pair.product} url={pair.url} /></strong> count?
                      </p>
                      <p className="text-[13px] text-(--color-ink-2)">
                        {pair.sale}
                        {pair.description && ` · ${pair.description}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      {answerButton(pair, 'Yes', 'yes')}
                      {answerButton(pair, 'No', 'no')}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {answered.length > 0 && (
              <details className="border-t border-(--color-border)">
                <summary className="cursor-pointer px-6 py-3 text-[13px] font-semibold">
                  Past answers ({answered.length})
                </summary>
                <ul className={rows}>
                  {answered.map((pair) => (
                    <li key={keyOf(pair)} className="flex items-center gap-4 px-6 py-3">
                      <div className="min-w-0 flex-1 text-sm">
                        {pair.ingredient}
                        <p className="text-[13px] text-(--color-ink-2)">
                          <ProductName store={store} name={pair.product} url={pair.url} /> · {pair.decidedBy === 'cook' ? 'You' : 'The AI'} said{' '}
                          {pair.verdict}
                        </p>
                      </div>
                      {answerButton(pair, 'Undo', null)}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        ))}

      {deal && (
        <DealRecipes deal={deal} recipesListed={recipesListed} onClose={() => setSelected(null)} />
      )}
    </div>
  )
}
