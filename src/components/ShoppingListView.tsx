'use client'

import { useState } from 'react'
import { button, card, field } from '@/components/ui'
import { cn, formatQuantity } from '@/lib/utils'

export interface ShoppingItemView {
  id: string
  name: string
  quantity: number | null
  unit: string | null
  checked: boolean
  note: string | null
  category: string | null
  sourceTitles: string[]
  /** Why a line that was checked no longer is. */
  changeNote?: string | null
  sale?: SaleView | null
}

export interface SaleView {
  /** "$8.99/lb, 25% off" */
  note: string
  /** The product the price is for, and how long it lasts. */
  detail: string | null
  ended: boolean
}

/** Uncategorised items sort last, under a heading of their own. */
const UNGROUPED = 'Other'

/**
 * Groups rows under their ingredient category, preserving the order the list
 * itself is in. The mockup shops by aisle -- produce together, dairy together
 * -- which is the order a person actually walks a shop in.
 */
function byCategory(rows: ShoppingItemView[]): [string, ShoppingItemView[]][] {
  const groups = new Map<string, ShoppingItemView[]>()
  for (const row of rows) {
    const key = row.category ?? UNGROUPED
    const bucket = groups.get(key)
    if (bucket) bucket.push(row)
    else groups.set(key, [row])
  }
  // Manually added items have no category; they belong at the end rather than
  // wherever the first one happened to land.
  return [...groups.entries()].sort(([a], [b]) =>
    a === UNGROUPED ? 1 : b === UNGROUPED ? -1 : 0,
  )
}

function quantityOf(row: ShoppingItemView): string {
  return [formatQuantity(row.quantity), row.unit].filter(Boolean).join(' ')
}

export function ShoppingListView({
  listId,
  items,
  keepChecked = false,
}: {
  listId: string
  items: ShoppingItemView[]
  /**
   * Set for a week's list, which can be updated from its recipes. Clearing a
   * bought line there would forget it was bought, and the next update would put
   * it back, so checked lines are hidden instead.
   */
  keepChecked?: boolean
}) {
  const [rows, setRows] = useState(items)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  const [saleOnly, setSaleOnly] = useState(false)
  const [hideChecked, setHideChecked] = useState(false)

  const onSale = (row: ShoppingItemView) => row.sale != null && !row.sale.ended
  const saleCount = rows.filter(onSale).length
  const visible = rows.filter(
    // The filter's button goes when nothing is on sale, so it stops applying too.
    (row) => (!saleOnly || saleCount === 0 || onSale(row)) && !(keepChecked && hideChecked && row.checked),
  )

  const checked = rows.filter((row) => row.checked).length
  const done = rows.length > 0 && checked === rows.length
  // One width for every category, so the amounts line up down the whole list.
  const quantityWidth = Math.max(0, ...rows.map((row) => quantityOf(row).length))

  /**
   * Removes the checked rows for good. Unlike toggle() this is not optimistic:
   * it throws work away, so the rows stay put until the server confirms rather
   * than vanishing and reappearing if the write failed.
   */
  async function clearChecked() {
    setError(null)
    setClearing(true)
    try {
      const response = await fetch(`/api/lists/${listId}/items`, {
        method: 'DELETE',
      })
      if (!response.ok) throw new Error()
      setRows((current) => current.filter((row) => !row.checked))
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
  async function toggle(id: string, checked: boolean) {
    setRows((current) =>
      current.map((row) =>
        row.id === id ? { ...row, checked, changeNote: checked ? null : row.changeNote } : row,
      ),
    )
    setError(null)
    try {
      const response = await fetch(`/api/lists/${listId}/items`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ itemId: id, checked }),
      })
      if (!response.ok) throw new Error()
    } catch {
      setRows((current) =>
        current.map((row) => (row.id === id ? { ...row, checked: !checked } : row)),
      )
      setError('Could not save that change.')
    }
  }

  async function add() {
    const name = draft.trim()
    if (name === '') return
    setError(null)
    try {
      const response = await fetch(`/api/lists/${listId}/items`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      if (!response.ok) throw new Error()
      const item: ShoppingItemView = await response.json()
      // The draft is cleared only once the item exists, so a failed add leaves
      // what was typed in the box to retry.
      setDraft('')
      setRows((current) => [...current, { ...item, sourceTitles: [] }])
    } catch {
      setError('Could not add that item.')
    }
  }

  return (
    <div className="space-y-6">
      {/* Progress is the one thing worth knowing at a glance mid-shop: how much
          is left. The bar is decorative -- the count beside it carries the same
          information as text -- so it is hidden from the accessibility tree. */}
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div
            aria-hidden
            className="h-1.5 min-w-24 flex-1 overflow-hidden rounded-full bg-(--color-border)"
          >
            <div
              className="h-full rounded-full bg-(--color-accent) transition-[width] duration-300"
              style={{ width: `${(checked / rows.length) * 100}%` }}
            />
          </div>
          <p role="status" className="tnum shrink-0 text-[13px] text-(--color-ink-2)">
            {done ? 'All done' : `${checked} of ${rows.length} in the basket`}
          </p>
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
          {checked > 0 && keepChecked && (
            <button
              type="button"
              aria-pressed={hideChecked}
              onClick={() => setHideChecked((on) => !on)}
              className={button({ variant: 'ghost', size: 'sm' })}
            >
              {hideChecked ? `Show ${checked} checked` : `Hide ${checked} checked`}
            </button>
          )}
          {checked > 0 && !keepChecked && (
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
      )}

      {/* Clearing the last item leaves the card an empty shell, so say what
          happened rather than rendering a blank frame. */}
      {rows.length === 0 ? (
        <p className="rounded-[12px] border border-dashed border-(--color-border) px-6 py-8 text-center text-sm text-(--color-ink-2)">
          Nothing left on this list. Add an item below to keep going.
        </p>
      ) : visible.length === 0 ? (
        <p className="rounded-[12px] border border-dashed border-(--color-border) px-6 py-8 text-center text-sm text-(--color-ink-2)">
          Everything {saleOnly ? 'on sale ' : ''}is in the basket.
        </p>
      ) : (
        /* One card per aisle, so a wide screen shows several side by side
           instead of stretching each row into a checkbox and a lot of nothing. */
        <div
          style={{ '--quantity-width': `${quantityWidth}ch` } as React.CSSProperties}
          className="card-columns"
        >
          {byCategory(visible).map(([category, group]) => (
            <section
              key={category}
              className={cn(card, 'overflow-hidden py-1.5')}
            >
              <h2 className="eyebrow px-6 pt-3 pb-1.5">{category}</h2>
              <ul>
                {group.map((row) => {
                  const source = row.sourceTitles.join(', ')
                  return (
                    <li key={row.id}>
                      {/* A full-width row: in a shop this is tapped one-handed. */}
                      <label className="flex cursor-pointer items-center gap-x-3.5 gap-y-0.5 px-6 max-sm:flex-wrap py-2.5 transition-colors hover:bg-(--color-accent-soft)">
                        <input
                          type="checkbox"
                          className="size-[17px] shrink-0 cursor-pointer"
                          checked={row.checked}
                          onChange={(event) =>
                            void toggle(row.id, event.target.checked)
                          }
                        />
                        {/* The measure gets a column as wide as the longest
                            one on the list, so amounts line up down one edge
                            while shopping and none breaks across lines. */}
                        <span className="tnum w-[max(4.5rem,var(--quantity-width))] shrink-0 text-right text-[13px] font-semibold whitespace-nowrap text-(--color-accent)">
                          {quantityOf(row)}
                        </span>
                        <span
                          className={cn(
                            'min-w-0 flex-1 text-sm transition-colors',
                            row.checked && 'text-(--color-ink-2) line-through',
                          )}
                        >
                          {row.name}
                          {row.changeNote && (
                            <span className="block text-[12px] text-(--color-alert)">
                              {row.changeNote}
                            </span>
                          )}
                          {row.sale && (
                            <span className="mt-0.5 block text-[12px] text-(--color-ink-2)">
                              <span
                                className={cn(
                                  'mr-1.5 inline-block rounded-[4px] px-1.5 py-px font-semibold',
                                  row.sale.ended
                                    ? 'line-through'
                                    : 'bg-(--color-accent-soft) text-(--color-accent)',
                                )}
                              >
                                {row.sale.note}
                              </span>
                              {row.sale.detail}
                            </span>
                          )}
                        </span>
                        {/* Why this is on the list -- secondary to the item, so
                            it sits out on the right rather than inline, or on
                            its own line on a phone. */}
                        {source !== '' && (
                          <span className="ml-auto max-w-[40%] shrink text-right max-sm:w-full max-sm:max-w-none text-[11px] text-(--color-ink-2)">
                            {source}
                          </span>
                        )}
                      </label>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <div className="flex max-w-md gap-2">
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
        <button
          type="button"
          onClick={() => void add()}
          className={button({ variant: 'secondary' })}
        >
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
    </div>
  )
}
