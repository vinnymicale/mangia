'use client'

import { useEffect, useLayoutEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { GripVertical, Trash2, X } from 'lucide-react'
import { PageTitle, button, card, field } from '@/components/ui'
import type { SelectOption } from '@/components/Select'
import { SendToPlan, type ListRecipe } from '@/components/SendToPlan'
import SnackReminder, { type SnackOption } from '@/components/SnackReminder'
import { useRowDrag } from '@/components/useRowDrag'
import { UNPLACED, groupByAisle, inAisleOrder, moveLine, type ListView } from '@/lib/list-shared'
import { formatTimes } from '@/lib/scale'
import { cn, formatQuantity } from '@/lib/utils'

export interface ShoppingItemView {
  id: string
  name: string
  quantity: number | null
  unit: string | null
  checked: boolean
  /** Section of the store, or null when it is anyone's guess. */
  category: string | null
  /** Its place in the aisle view, once anything there has been moved. */
  aisleOrder: number | null
  /** Bought to snack on. */
  snack: boolean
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
  weeks,
  snackOptions = [],
  initialView,
}: {
  items: ShoppingItemView[]
  /** Recipes with something still to buy. */
  recipes: ListRecipe[]
  /** The weeks recipes can be sent to on the Plan page, soonest first. */
  weeks: SelectOption[]
  /** What could be added to snack on, before exporting. */
  snackOptions?: SnackOption[]
  initialView: ListView
}) {
  const router = useRouter()
  const [rows, setRows] = useState(items)
  const [seen, setSeen] = useState(items)
  const [view, setView] = useState(initialView)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  // Clearing everything asks first: there is no getting it back.
  const [confirming, setConfirming] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  // Moves not saved yet, and the last of them, so they are saved in order.
  const [moving, setMoving] = useState(0)
  const unsaved = useRef(0)
  const lastMove = useRef<Promise<void>>(Promise.resolve())
  const refocus = useRef<string | null>(null)
  const [saleOnly, setSaleOnly] = useState(false)
  const [pending, startTransition] = useTransition()

  // Boxes ticked since the last refresh was asked for. Its answer may have been
  // read before the tick was saved, and must not appear to undo it.
  const [ticked, setTicked] = useState<Record<string, boolean>>({})

  // Rows are kept here so a tap shows at once, and replaced whenever the
  // server sends the list again. Not during a move: that copy may be from before
  // it, and another is asked for once it is saved.
  if (seen !== items) {
    setSeen(items)
    if (moving === 0) {
      setRows(items.map((row) => ({ ...row, checked: ticked[row.id] ?? row.checked })))
    }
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

  // A row moved to another section by key is drawn anew, and loses the focus.
  useLayoutEffect(() => {
    if (refocus.current === null) return
    document.getElementById(`move-${refocus.current}`)?.focus()
    refocus.current = null
  })

  const drag = useRowDrag((id, { section, afterId }) =>
    move(id, afterId, section === '' ? null : section),
  )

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
   * Shows a move at once, then saves it. Moves are saved one after another, as
   * each says which row it goes after.
   */
  function move(id: string, afterId: string | null, aisle: string | null) {
    const next = moveLine(rows, id, afterId, aisle)
    const same = next.every(
      (row, index) =>
        row.id === rows[index].id && (row.category ?? UNPLACED) === (rows[index].category ?? UNPLACED),
    )
    if (same && inAisleOrder(next).every((row, index) => row.id === inAisleOrder(rows)[index].id)) return

    const before = rows
    setRows(next)
    setError(null)
    unsaved.current += 1
    setMoving((count) => count + 1)
    lastMove.current = lastMove.current.then(async () => {
      try {
        const response = await fetch('/api/list/order', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ itemId: id, afterId, aisle }),
        })
        // 404 is a row cleared from the other phone; the refresh takes it away.
        if (!response.ok && response.status !== 404) throw new Error()
      } catch {
        // Only the order goes back: rows may have been checked meanwhile.
        const was = new Map(before.map((row, index) => [row.id, { ...row, index }]))
        const place = (row: ShoppingItemView) => was.get(row.id)?.index ?? before.length
        setRows((current) =>
          current
            .map((row) => {
              const old = was.get(row.id)
              return old ? { ...row, category: old.category, aisleOrder: old.aisleOrder } : row
            })
            .sort((a, b) => place(a) - place(b)),
        )
        setError('Could not save that move.')
      }
      unsaved.current -= 1
      setMoving((count) => count - 1)
      if (unsaved.current === 0) router.refresh()
    })
  }

  /** One place up or down, on into the next section at the end of one. */
  function nudge(row: ShoppingItemView, by: -1 | 1) {
    const sections: [string | null, ShoppingItemView[]][] =
      view === 'aisle' ? groupByAisle(inAisleOrder(visible), true) : [[null, visible]]
    const at = sections.findIndex(([, group]) => group.some((other) => other.id === row.id))
    const [aisle, group] = sections[at]
    const index = group.findIndex((other) => other.id === row.id)
    const next = index + by
    let place = `${next + 1} of ${group.length}`
    if (next >= 0 && next < group.length) {
      move(row.id, by === 1 ? group[next].id : (group[next - 1]?.id ?? null), aisle)
    } else {
      const neighbour = sections[at + by]
      if (neighbour === undefined) return
      const [name, others] = neighbour
      move(row.id, by === 1 ? null : (others.at(-1)?.id ?? null), name)
      place = `${name}, ${by === 1 ? 1 : others.length + 1} of ${others.length + 1}`
    }
    refocus.current = row.id
    setAnnouncement(`${row.name} moved to ${place}`)
  }

  /**
   * Removes the checked rows, or every row, for good. Unlike toggle() this is not optimistic:
   * it throws work away, so the rows stay put until the server confirms rather
   * than vanishing and reappearing if the write failed.
   */
  async function clear(all: boolean) {
    setError(null)
    setClearing(true)
    try {
      const response = await fetch(`/api/list/items${all ? '?all=1' : ''}`, { method: 'DELETE' })
      if (!response.ok) throw new Error()
      setRows((current) => (all ? [] : current.filter((row) => !row.checked)))
      // It clears what anyone has checked, which may be more than showed here.
      router.refresh()
    } catch {
      setError('Could not clear those items.')
    } finally {
      setConfirming(false)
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

  const line = (row: ShoppingItemView, index: number) => {
    const source = [...(row.snack ? ['Snack'] : []), ...row.sourceTitles].join(', ')
    const { target } = drag
    const here = target !== null && target.section === (view === 'aisle' ? (row.category ?? UNPLACED) : '')
    return (
      <li
        key={row.id}
        data-row={row.id}
        className={cn(
          'flex items-stretch',
          drag.dragging === row.id && 'opacity-40',
          // The line showing where a dragged row would land.
          here && target.afterId === row.id && 'shadow-[inset_0_-2px_0_var(--color-accent)]',
          here && target.afterId === null && index === 0 && 'shadow-[inset_0_2px_0_var(--color-accent)]',
        )}
      >
        {/* Outside the label, so a drag never ticks the box. Only the handle
            takes the finger; anywhere else on the row still scrolls. */}
        <button
          type="button"
          id={`move-${row.id}`}
          aria-label={`Move ${row.name}`}
          title="Drag to move, or use the up and down arrow keys"
          onPointerDown={(event) => drag.start(event, row.id)}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
            event.preventDefault()
            nudge(row, event.key === 'ArrowUp' ? -1 : 1)
          }}
          className="flex w-10 shrink-0 cursor-grab touch-none items-center justify-end pr-1 text-(--color-ink-2)/60 select-none hover:text-(--color-ink)"
        >
          <GripVertical className="size-4" aria-hidden />
        </button>
        {/* A full-width row: in a shop this is tapped one-handed. */}
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-x-3.5 gap-y-0.5 py-2.5 pr-6 pl-2 transition-colors hover:bg-(--color-accent-soft) max-sm:flex-wrap max-sm:pr-4">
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
          <div className="flex flex-wrap items-center gap-2">
            {rows.length > 0 && (
              <SnackReminder
                href={view === 'aisle' ? '/list/print?view=aisle' : '/list/print'}
                snacks={rows.filter((row) => row.snack && !row.checked).map((row) => row.name)}
                options={snackOptions}
              />
            )}
            <Link href="/list/shop" className={button({ size: 'sm' })}>
              Plan this week&rsquo;s shop
            </Link>
          </div>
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
                    {recipe.times !== 1 && ` ×${formatTimes(recipe.times)}`}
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
            <div className="w-full pt-1.5">
              <SendToPlan recipes={recipes} weeks={weeks} />
            </div>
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
                  onClick={() => void clear(false)}
                  disabled={clearing}
                  className={button({ variant: 'ghost', size: 'sm' })}
                >
                  {clearing && !confirming ? 'Clearing…' : `Clear ${checked} checked`}
                </button>
              )}
              {confirming ? (
                <span className="inline-flex items-center gap-1 sm:ml-auto">
                  <button
                    type="button"
                    onClick={() => void clear(true)}
                    disabled={clearing}
                    className={cn(
                      button({ size: 'sm' }),
                      'bg-(--color-alert) text-white hover:bg-(--color-alert)',
                    )}
                  >
                    {clearing ? 'Clearing…' : `Remove ${rows.length === 1 ? 'the 1 item' : `all ${rows.length} items`}`}
                  </button>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setConfirming(false)}
                    disabled={clearing}
                    className={button({ variant: 'ghost', size: 'sm' })}
                  >
                    Cancel
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  disabled={clearing}
                  className={cn(button({ variant: 'ghost', size: 'sm' }), 'sm:ml-auto')}
                >
                  <Trash2 className="size-3.5" aria-hidden />
                  Clear list
                </button>
              )}
            </div>

            <p aria-live="polite" className="sr-only">{announcement}</p>
            {drag.dragging !== null && (
              <div
                ref={drag.chip}
                aria-hidden
                className={cn(card, 'pointer-events-none fixed top-0 left-0 z-50 max-w-[14rem] truncate px-3 py-1.5 text-sm font-medium')}
              >
                {rows.find((row) => row.id === drag.dragging)?.name}
              </div>
            )}
            {/* The page is scrolled by hand as sections come and go, so the
                browser must not also correct for it. The room below is so that
                there is always enough page to scroll. */}
            <div
              ref={drag.container}
              className={cn('[overflow-anchor:none]', drag.dragging !== null && view === 'aisle' && 'pb-[100vh]')}
              style={{ '--quantity-width': `${quantityWidth * 0.8}ch` } as React.CSSProperties}>
              {view === 'added' ? (
                <ul aria-label="Items" data-section="" className={cn(card, 'overflow-hidden py-1.5')}>
                  {visible.map(line)}
                </ul>
              ) : (
                /* One card per aisle, in the order the store is walked. */
                <div className="space-y-4">
                  {groupByAisle(inAisleOrder(visible), drag.dragging !== null).map(([aisle, group]) => (
                    <section
                      key={aisle}
                      aria-label={aisle}
                      data-section={aisle}
                      className={cn(
                        card,
                        'overflow-hidden py-1.5',
                        // Empty ones are only here to be dropped on.
                        group.length === 0 && 'border-dashed shadow-none',
                        drag.target?.section === aisle && 'border-(--color-accent)',
                      )}
                    >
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
