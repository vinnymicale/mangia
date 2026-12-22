'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Printer, X } from 'lucide-react'
import { PageTitle, button, card, field } from '@/components/ui'
import { groupByAisle, type ListView } from '@/lib/list-shared'
import { cn, formatQuantity } from '@/lib/utils'

export interface ShoppingItemView {
  id: string
  name: string
  quantity: number | null
  unit: string | null
  checked: boolean
  /** Section of the store, or null when it is anyone's guess. */
  category: string | null
  sourceTitles: string[]
  sale: SaleView | null
}

export interface SaleView {
  /** "$8.99/lb, 25% off" */
  note: string
  /** The product the price is for, and how long it lasts. */
  detail: string
}

const VIEWS: { value: ListView; label: string }[] = [
  { value: 'added', label: 'As added' },
  { value: 'aisle', label: 'By aisle' },
]

function quantityOf(row: ShoppingItemView): string {
  return [formatQuantity(row.quantity), row.unit].filter(Boolean).join(' ')
}

/** The household's one shopping list. */
export function ShoppingListView({
  items,
  recipes,
  initialView,
}: {
  items: ShoppingItemView[]
  /** Recipes with something still to buy. */
  recipes: { id: string; title: string }[]
  initialView: ListView
}) {
  const router = useRouter()
  const [rows, setRows] = useState(items)
  const [seen, setSeen] = useState(items)
  const [view, setView] = useState(initialView)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  const [saleOnly, setSaleOnly] = useState(false)
  const [pending, startTransition] = useTransition()

  // Boxes ticked since the last refresh was asked for. Its answer may have been
  // read before the tick was saved, and must not appear to undo it.
  const [ticked, setTicked] = useState<Record<string, boolean>>({})

  // Rows are kept here so a tap shows at once, and replaced whenever the
  // server sends the list again.
  if (seen !== items) {
    setSeen(items)
    setRows(items.map((row) => ({ ...row, checked: ticked[row.id] ?? row.checked })))
  }

  // Two people shop from this. Coming back to the page picks up what the other
  // one has added or checked.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      setTicked({})
      router.refresh()
    }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [router])

  const saleCount = rows.filter((row) => row.sale !== null).length
  // The filter's button goes when nothing is on sale, so it stops applying too.
  const visible = saleOnly && saleCount > 0 ? rows.filter((row) => row.sale !== null) : rows
  const checked = rows.filter((row) => row.checked).length
  const done = rows.length > 0 && checked === rows.length
  // One width for the whole list, so the amounts line up all the way down.
  // Letters run narrower than the digit a `ch` measures, hence the 0.8 below.
  const quantityWidth = Math.max(0, ...rows.map((row) => quantityOf(row).length))

  function show(next: ListView) {
    setView(next)
    // In the address so a reload keeps it, without asking the server again.
    window.history.replaceState(null, '', next === 'aisle' ? '/list?view=aisle' : '/list')
  }

  /**
   * Removes the checked rows for good. Unlike toggle() this is not optimistic:
   * it throws work away, so the rows stay put until the server confirms rather
   * than vanishing and reappearing if the write failed.
   */
  async function clearChecked() {
    setError(null)
    setClearing(true)
    try {
      const response = await fetch('/api/list/items', { method: 'DELETE' })
      if (!response.ok) throw new Error()
      setRows((current) => current.filter((row) => !row.checked))
      // It clears what anyone has checked, which may be more than showed here.
      router.refresh()
    } catch {
      setError('Could not clear those items.')
    } finally {
      setClearing(false)
    }
  }

  /**
   * The checkbox updates optimistically -- ticking things off should feel
   * instant while shopping -- and reverts if the write did not land, so the
   * box never shows a state the server disagrees with.
   */
  async function toggle(id: string, next: boolean) {
    const mark = (value: boolean) => {
      setTicked((current) => ({ ...current, [id]: value }))
      setRows((current) => current.map((row) => (row.id === id ? { ...row, checked: value } : row)))
    }
    mark(next)
    setError(null)
    try {
      const response = await fetch('/api/list/items', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ itemId: id, checked: next }),
      })
      if (response.status === 404) {
        // Cleared from the other phone. Take the row away rather than undo it.
        setRows((current) => current.filter((row) => row.id !== id))
        router.refresh()
        return
      }
      if (!response.ok) throw new Error()
    } catch {
      mark(!next)
      setError('Could not save that change.')
    }
  }

  async function add() {
    const name = draft.trim()
    if (name === '') return
    setError(null)
    try {
      const response = await fetch('/api/list/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      if (!response.ok) throw new Error()
      const item: ShoppingItemView = await response.json()
      // The draft is cleared only once the item exists, so a failed add leaves
      // what was typed in the box to retry.
      setDraft('')
      setRows((current) => [...current, item])
      router.refresh()
    } catch {
      setError('Could not add that item.')
    }
  }

  async function removeRecipe(recipeId: string) {
    setError(null)
    try {
      const response = await fetch('/api/list/recipes', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipeId }),
      })
      if (!response.ok) throw new Error()
      startTransition(() => router.refresh())
    } catch {
      setError('Could not take that recipe off.')
    }
  }

  const line = (row: ShoppingItemView) => {
    const source = row.sourceTitles.join(', ')
    return (
      <li key={row.id}>
        {/* A full-width row: in a shop this is tapped one-handed. */}
        <label className="flex cursor-pointer items-center gap-x-3.5 gap-y-0.5 px-6 py-2.5 transition-colors hover:bg-(--color-accent-soft) max-sm:flex-wrap max-sm:px-4">
          <input
            type="checkbox"
            className="size-[18px] shrink-0 cursor-pointer"
            checked={row.checked}
            onChange={(event) => void toggle(row.id, event.target.checked)}
          />
          {/* The measure gets a column as wide as the longest one on the list,
              so amounts line up down one edge and none breaks across lines. A
              phone has no room for that, so there it just leads the name. */}
          <span
            className={cn(
              'tnum w-[max(3rem,var(--quantity-width))] shrink-0 text-right text-[13px] font-semibold whitespace-nowrap text-(--color-accent) max-sm:w-auto max-sm:empty:hidden',
              row.checked && 'text-(--color-ink-2) line-through',
            )}
          >
            {quantityOf(row)}
          </span>
          <span className="min-w-0 flex-1 text-sm">
            <span className={cn('transition-colors', row.checked && 'text-(--color-ink-2) line-through')}>
              {row.name}
            </span>
            {row.sale && !row.checked && (
              <span className="mt-0.5 block text-[12px] text-(--color-ink-2)">
                <span className="mr-1.5 inline-block rounded-[4px] bg-(--color-accent-soft) px-1.5 py-px font-semibold text-(--color-accent)">
                  {row.sale.note}
                </span>
                {row.sale.detail}
              </span>
            )}
          </span>
          {/* Why this is on the list -- secondary to the item, so it sits out
              on the right, or on its own line on a phone. */}
          {source !== '' && (
            <span className="ml-auto max-w-[40%] shrink text-right text-[11px] text-(--color-ink-2) max-sm:w-full max-sm:max-w-none max-sm:pl-8 max-sm:text-left">
              {source}
            </span>
          )}
        </label>
      </li>
    )
  }

  return (
    <section>
      <PageTitle
        count={`${rows.length} ${rows.length === 1 ? 'item' : 'items'}`}
        action={
          rows.length > 0 && (
            <Link
              href={view === 'aisle' ? '/list/print?view=aisle' : '/list/print'}
              className={button({ variant: 'secondary', size: 'sm' })}
            >
              <Printer className="size-3.5" aria-hidden />
              Export
            </Link>
          )
        }
      >
        Shopping list
      </PageTitle>

      <div className="space-y-6">
        <div className="flex gap-2">
          <input
            aria-label="Add an item"
            placeholder="Add an item"
            className={cn(field, 'min-w-0 flex-1')}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void add()
              }
            }}
          />
          <button type="button" onClick={() => void add()} className={button({ variant: 'secondary' })}>
            Add
          </button>
        </div>

        {error !== null && (
          <p
            role="alert"
            className="rounded-lg bg-(--color-alert-soft) px-4 py-3 text-sm text-(--color-alert)"
          >
            {error}
          </p>
        )}

        {recipes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="eyebrow mr-0.5">From</span>
            <ul aria-label="Recipes on the list" className="contents">
              {recipes.map((recipe) => (
                <li
                  key={recipe.id}
                  className="flex items-center rounded-[5px] bg-(--color-accent-soft) pl-2.5 text-(--color-accent)"
                >
                  <Link href={`/recipes/${recipe.id}`} className="py-1 font-serif text-xs font-medium italic">
                    {recipe.title}
                  </Link>
                  <button
                    type="button"
                    aria-label={`Take ${recipe.title} off the list`}
                    disabled={pending}
                    onClick={() => void removeRecipe(recipe.id)}
                    className="cursor-pointer px-2 py-1.5"
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {rows.length === 0 ? (
          <p className="rounded-[12px] border border-dashed border-(--color-border) px-6 py-8 text-center text-sm text-(--color-ink-2)">
            The list is empty. Type an item above, or add a recipe.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
              <div role="group" aria-label="Order" className="flex rounded-[7px] border border-(--color-border-hi) p-0.5">
                {VIEWS.map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={view === value}
                    onClick={() => show(value)}
                    className={cn(
                      'cursor-pointer rounded-[5px] px-3 py-1 text-[13px] font-semibold transition-colors',
                      view === value
                        ? 'bg-(--color-accent) text-(--color-accent-ink)'
                        : 'text-(--color-ink-2) hover:text-(--color-ink)',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {saleCount > 0 && (
                <button
                  type="button"
                  aria-pressed={saleOnly}
                  onClick={() => setSaleOnly((on) => !on)}
                  className={button({ variant: saleOnly ? 'primary' : 'secondary', size: 'sm' })}
                >
                  On sale ({saleCount})
                </button>
              )}
              <p role="status" className="tnum text-[13px] text-(--color-ink-2)">
                {done ? 'All done' : `${checked} of ${rows.length} in the basket`}
              </p>
              {checked > 0 && (
                <button
                  type="button"
                  onClick={() => void clearChecked()}
                  disabled={clearing}
                  className={button({ variant: 'ghost', size: 'sm' })}
                >
                  {clearing ? 'Clearing…' : `Clear ${checked} checked`}
                </button>
              )}
            </div>

            <div style={{ '--quantity-width': `${quantityWidth * 0.8}ch` } as React.CSSProperties}>
              {view === 'added' ? (
                <ul aria-label="Items" className={cn(card, 'overflow-hidden py-1.5')}>
                  {visible.map(line)}
                </ul>
              ) : (
                /* One card per aisle, in the order the store is walked. */
                <div className="space-y-4">
                  {groupByAisle(visible).map(([aisle, group]) => (
                    <section key={aisle} aria-label={aisle} className={cn(card, 'overflow-hidden py-1.5')}>
                      <h2 className="eyebrow px-6 pt-3 pb-1.5 max-sm:px-4">{aisle}</h2>
                      <ul>{group.map(line)}</ul>
                    </section>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  )
}
