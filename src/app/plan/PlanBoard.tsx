'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { cn } from '@/lib/utils'
import { daysOfWeek, slotKey } from '@/lib/plan/dates'
import type { PlanWeek, PoolItem } from '@/lib/db/plan'
import { MEALS, planHref, type PlanWindow } from './window'
import { DeleteButton } from '@/components/DeleteButton'
import RemoveButton from './RemoveButton'
import RecipeSearch from './RecipeSearch'

// Two formatters, not one: asking en-US for {weekday, day} together resolves to
// "23 Mon", and the column heading reads weekday first.
const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' })
const DAY_NUM = new Intl.DateTimeFormat('en-US', { day: 'numeric', timeZone: 'UTC' })

function dayHeading(day: Date): string {
  return `${WEEKDAY.format(day)} ${DAY_NUM.format(day)}`
}

// Manual entries sit with the recipes: to the cook they are the same thing,
// one just isn't saved in Mangia yet.
const GROUPS: { heading: string; kinds: string[] }[] = [
  { heading: 'Recipes', kinds: ['recipe', 'manual'] },
  { heading: 'Meals', kinds: ['meal'] },
  { heading: 'Groceries', kinds: ['grocery'] },
]

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** What is being dragged: a pool item onto a slot, or a slot entry elsewhere. */
type Drag = { kind: 'item'; id: string } | { kind: 'slot'; id: string }

/**
 * One client component owns the whole week's interaction, because dragging
 * from the pool to the calendar crosses both halves: splitting them would mean
 * lifting the selection into a context for no gain.
 */
export default function PlanBoard({
  week,
  window: planWindow,
  importBox,
}: {
  week: PlanWeek
  window: PlanWindow
  /**
   * The paste box, passed in rather than rendered here: it belongs in the
   * sidebar beside the week, but it is composed on the server and this
   * component owns the only layout that knows where that sidebar is.
   */
  importBox?: React.ReactNode
}) {
  const router = useRouter()
  // Tap-to-assign: the pool item waiting for a slot. Touch has no drag.
  const [selected, setSelected] = useState<string | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  const weekStart = isoDate(week.weekStart)

  async function send(url: string, init: RequestInit, failure: string) {
    setError(null)
    const response = await fetch(url, init)
    if (!response.ok) {
      setError(failure)
      return
    }
    startTransition(() => router.refresh())
  }

  function assign(itemId: string, date: Date, meal: string) {
    return send(
      '/api/plan/slots',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ itemId, date: isoDate(date), meal }),
      },
      'Could not put that on the calendar.',
    )
  }

  function move(slotId: string, date: Date, meal: string) {
    return send(
      `/api/plan/slots/${slotId}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ date: isoDate(date), meal }),
      },
      'Could not move that.',
    )
  }

  function unassign(slotId: string) {
    return send(
      `/api/plan/slots/${slotId}`,
      { method: 'DELETE' },
      'Could not take that off the calendar.',
    )
  }

  /** A pool row: select it, or deselect it if it was already the selection. */
  function tapItem(id: string) {
    setSelected((current) => (current === id ? null : id))
  }

  /** A slot: assign the selection if there is one, otherwise do nothing. */
  function tapSlot(date: Date, meal: string) {
    if (selected === null) return
    const itemId = selected
    setSelected(null)
    void assign(itemId, date, meal)
  }

  function drop(date: Date, meal: string) {
    if (drag === null) return
    const current = drag
    setDrag(null)
    if (current.kind === 'item') void assign(current.id, date, meal)
    else void move(current.id, date, meal)
  }

  return (
    <div className="space-y-4">
      {error && (
        <p className="text-[13px] text-(--color-alert)" role="alert">
          {error}
        </p>
      )}

      {/*
        The week and the week's list sit side by side, not stacked: the cook
        reads their list while dragging from it onto days, and with the list
        below the week the early days scroll off the top of the screen exactly
        when they are needed. Below lg there is no room for two columns, so it
        stacks — week first, list under it.
      */}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_316px]">
        <div className="min-w-0 space-y-4">
          {/*
            One row per day, not one column: a day column at this page's 1120px is
            ~135px wide, which breaks "Creamy Mushroom + Greens Fusilli" over five
            lines. As rows, the date sits in a narrow left gutter and the three
            meals share the remaining width — ~230px each — and the week still
            reads top-to-bottom at a glance. Below sm there is no room for four
            columns, so a day stacks: heading, then its three meals.
          */}
          <div className="flex flex-col">
            {/* The meal names only need saying once, above the columns. */}
            <div
              className="mb-2 hidden gap-2.5 sm:grid sm:grid-cols-[92px_repeat(3,minmax(0,1fr))]"
              aria-hidden="true"
            >
              <span />
              {MEALS.map((meal) => (
                <span
                  key={meal}
                  className="text-[11px] uppercase tracking-[0.06em] text-(--color-ink-2)"
                >
                  {meal}
                </span>
              ))}
            </div>

            {daysOfWeek(week.weekStart).map((day, index) => {
              const heading = dayHeading(day)
              return (
                <div
                  key={isoDate(day)}
                  data-date={isoDate(day)}
                  role="group"
                  aria-label={heading}
                  className={cn(
                    'grid grid-cols-1 items-stretch gap-2.5 py-2.5',
                    'sm:grid-cols-[92px_repeat(3,minmax(0,1fr))]',
                    // A rule between rows, and none above the first.
                    index > 0 && 'border-t border-(--color-border)',
                    index === 0 && 'pt-0',
                  )}
                >
                  <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:items-start sm:gap-0.5 sm:pt-1">
                    <h3 className="text-[14px] font-bold text-(--color-ink)">{heading}</h3>
                    <DeleteButton
                      endpoint={`/api/plan/days/${isoDate(day)}`}
                      redirectTo={planHref(planWindow)}
                      label="clear"
                      confirmLabel={`Clear ${heading}`}
                    />
                  </div>
                  {MEALS.map((meal) => {
                    const entries = week.slots[slotKey(day, meal)] ?? []
                    return (
                      /*
                        The whole slot is the tap target, entries included: a
                        <button> may not wrap the entries' own Remove buttons, so
                        this carries the role by hand, keyboard included.
                      */
                      <div
                        key={meal}
                        data-meal={meal}
                        className={cn(
                          'rounded-[9px] border border-(--color-border) transition-colors',
                          // Empty slots still need to be a visible drop target, and
                          // a uniform floor keeps the three meals aligned across
                          // the row however long the names in them run.
                          'min-h-[64px]',
                          // The slot only does something when there is a selection
                          // to drop into it, so it only looks clickable then.
                          selected !== null
                            ? 'cursor-pointer border-dashed border-(--color-accent) hover:bg-(--color-accent-soft)'
                            : 'cursor-default',
                          drag !== null && 'border-dashed border-(--color-border-hi)',
                        )}
                        role="button"
                        tabIndex={0}
                        aria-label={`${heading} ${meal}`}
                        onClick={(event) => {
                          // A tap on an entry's own Remove button is not a tap on
                          // the slot; a tap anywhere else in it is.
                          if ((event.target as HTMLElement).closest('button') !== null) return
                          tapSlot(day, meal)
                        }}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter' && event.key !== ' ') return
                          if (event.target !== event.currentTarget) return
                          event.preventDefault()
                          tapSlot(day, meal)
                        }}
                        onDragOver={(event) => {
                          // Without preventDefault the browser refuses the drop.
                          if (drag !== null) event.preventDefault()
                        }}
                        onDrop={(event) => {
                          event.preventDefault()
                          drop(day, meal)
                        }}
                      >
                        {/* The column header above the week says the meal once, but
                            it is hidden on the stacked phone layout and invisible to
                            the row that scrolled past it, so each slot keeps its
                            own label. */}
                        <span className="block p-2 text-[11px] uppercase tracking-[0.06em] text-(--color-ink-2) sm:sr-only">
                          {meal}
                        </span>
                        <ul className="space-y-1 px-2 pb-2 sm:pt-2">
                          {entries.map((entry) => (
                            <li
                              key={entry.id}
                              className={cn(
                                'flex items-start gap-1 rounded-[6px] text-[13px] text-(--color-ink)',
                                // Grab, not pointer: this moves between slots.
                                'cursor-grab active:cursor-grabbing',
                                'hover:bg-(--color-surface-hi)',
                              )}
                              draggable
                              onDragStart={() => setDrag({ kind: 'slot', id: entry.id })}
                              onDragEnd={() => setDrag(null)}
                            >
                              {/* A long title wraps inside the slot instead of
                                  widening it; break-words catches the one-word
                                  names too long for the column. */}
                              <span className="min-w-0 break-words py-0.5">{entry.name}</span>
                              <span className="ml-auto">
                                <RemoveButton
                                  endpoint={`/api/plan/slots/${entry.id}`}
                                  name={entry.name}
                                />
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>

          {/*
            An explicit target, not dragend: dragend fires on a cancelled drag too,
            which would delete an entry the cook only meant to put back.
          */}
          {drag?.kind === 'slot' && (
            <div
              className="cursor-grabbing rounded-[9px] border border-dashed border-(--color-alert) bg-(--color-alert-soft) p-3 text-center text-[13px] text-(--color-alert)"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault()
                const id = drag.id
                setDrag(null)
                void unassign(id)
              }}
            >
              Drop here to unassign
            </div>
          )}
        </div>

        {/*
          Sticky only from lg up, where the sidebar sits beside a week tall
          enough to scroll past it; on the stacked layout sticky would pin the
          list over the week it belongs under.
        */}
        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-6">
          <div>
            <h3 className="mb-2 text-[13px] font-semibold text-(--color-ink)">Add</h3>
            <RecipeSearch weekStart={weekStart} />
          </div>

          {week.pool.length === 0 ? (
            <p className="text-(--color-ink-2)">Nothing in this week&rsquo;s list yet.</p>
          ) : (
            /*
              One flat list, not a list of lists: a group heading is not an item
              of the week, and nesting it as an <li> made every grocery match
              twice over — once as its group, once as itself.
            */
            <div aria-label="This week" role="list" className="space-y-4">
              {GROUPS.map(({ heading, kinds }) => {
                const items = week.pool.filter((i) => kinds.includes(i.kind))
                if (items.length === 0) return null
                return (
                  <div key={heading} role="presentation">
                    <h3 className="text-[13px] font-semibold text-(--color-ink)">{heading}</h3>
                    <ul role="presentation" className="mt-1 divide-y divide-(--color-border)">
                      {items.map((item) => (
                        <PoolRow
                          key={item.id}
                          item={item}
                          selected={selected === item.id}
                          onTap={() => tapItem(item.id)}
                          onDragStart={() => setDrag({ kind: 'item', id: item.id })}
                          onDragEnd={() => setDrag(null)}
                        />
                      ))}
                    </ul>
                  </div>
                )
              })}
            </div>
          )}

          {importBox}
        </div>
      </div>
    </div>
  )
}

/**
 * Groceries are not plannable — they are things in the box, not meals — so
 * they carry neither a drag handle nor a select button.
 */
function PoolRow({
  item,
  selected,
  onTap,
  onDragStart,
  onDragEnd,
}: {
  item: PoolItem
  selected: boolean
  onTap: () => void
  onDragStart: () => void
  onDragEnd: () => void
}) {
  const plannable = item.kind !== 'grocery'
  return (
    <li
      className={cn(
        'flex items-center gap-2 py-1.5 text-[14px]',
        // Only the plannable rows go anywhere, so only they offer the grab.
        plannable
          ? 'cursor-grab active:cursor-grabbing hover:bg-(--color-surface-hi)'
          : 'cursor-default',
        selected && 'bg-(--color-accent-soft)/50',
      )}
      /* The wrapping <ul> is presentational, so the row states the role itself. */
      role="listitem"
      data-item-id={item.id}
      draggable={plannable}
      onDragStart={plannable ? onDragStart : undefined}
      onDragEnd={plannable ? onDragEnd : undefined}
    >
      {plannable ? (
        <button
          className={cn(
            'cursor-pointer text-left text-(--color-ink) transition-colors hover:text-(--color-accent)',
            // The selected row is waiting for a slot; say so on the name too.
            selected && 'font-semibold text-(--color-accent)',
          )}
          type="button"
          aria-label={`Select ${item.name}`}
          onClick={onTap}
        >
          {item.name}
        </button>
      ) : (
        <span className="text-(--color-ink)">{item.name}</span>
      )}
      {item.quantity !== null && (
        <span className="text-[13px] text-(--color-ink-2)">&times;{item.quantity}</span>
      )}
      <span className="ml-auto text-[12px] text-(--color-ink-2)">{item.source}</span>
      <RemoveButton endpoint={`/api/plan/items/${item.id}`} name={item.name} />
    </li>
  )
}
