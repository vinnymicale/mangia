'use client'

import { Fragment, useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { BookOpen } from 'lucide-react'
import { cn } from '@/lib/utils'
import { daysOfWeek, laneKey, slotKey } from '@/lib/plan/dates'
import type { PlanWeek, PoolItem, SlotEntry } from '@/lib/db/plan'
import type { QuickAdd } from '@/lib/db/quickAdds'
import { hasGoals } from '@/lib/plan/goals'
import { formatMacros, type LaneMacros, type Macros } from '@/lib/plan/macros'
import GoalTotals from './GoalTotals'
import Portion from './Portion'
import { memberTone } from '@/lib/member-color'
import type { Member } from '@/lib/db/household-shared'
import { poolRowState, sortPoolRows, isPlannable } from '@/lib/plan/servings'
import { MEALS, planHref, type Meal, type PlanWindow } from './window'
import { QUIET } from './quiet'
import { DeleteButton } from '@/components/DeleteButton'
import { MemberAvatar } from '@/components/MemberAvatar'
import RemoveButton from './RemoveButton'
import QuickAdds from './QuickAdds'
import RecipeSearch from './RecipeSearch'
import ServingsStepper from './ServingsStepper'

// Two formatters, not one: asking en-US for {weekday, day} together resolves to
// "23 Mon", and the column heading reads weekday first.
const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' })
const DAY_NUM = new Intl.DateTimeFormat('en-US', { day: 'numeric', timeZone: 'UTC' })
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' })
const LONG_WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })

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

/** Something to put on a day: an entry of the week's list, or a quick add. */
type Pick = { kind: 'item' | 'quick'; id: string }

/** What is being dragged: a pick onto a slot, or a slot entry elsewhere. */
type Drag = Pick | { kind: 'slot'; id: string }

/** How the slot routes name a pick. */
function pickBody(pick: Pick) {
  return pick.kind === 'quick' ? { quickAddId: pick.id } : { itemId: pick.id }
}

/**
 * One column of a day. A member's lane, or the unassigned lane -- which has no
 * member and is shown only on days that still have slots in it.
 */
interface Lane {
  /** Null is the unassigned lane. */
  member: Member | null
  key: string
}

/**
 * The lanes a day shows: the unassigned one first when it holds anything,
 * then one per member.
 *
 * With no members at all this is a single memberless lane, which renders
 * exactly what the board did before lanes existed -- no chip, slots with
 * memberId null. That case is why the unassigned lane is not labelled here.
 */
function lanesForDay(
  week: PlanWeek,
  day: Date,
  members: Member[],
): Lane[] {
  if (members.length === 0) return [{ member: null, key: 'none' }]

  const hasUnassigned = MEALS.some((meal) => (week.slots[slotKey(day, meal, null)] ?? []).length > 0)
  const lanes: Lane[] = members.map((member) => ({ member, key: member.id }))
  // Before the people, not after: it is a leftover to clear, and burying it
  // behind three lanes is how it gets forgotten.
  if (hasUnassigned) lanes.unshift({ member: null, key: 'none' })
  return lanes
}

/**
 * One client component owns the whole week's interaction, because dragging
 * from the pool to the calendar crosses both halves: splitting them would mean
 * lifting the selection into a context for no gain.
 */
export default function PlanBoard({
  week,
  window: planWindow,
  members,
  quickAdds,
  today,
  importBox,
}: {
  week: PlanWeek
  window: PlanWindow
  /** The household, in lane order. Empty is a working state, not a gap. */
  members: Member[]
  /** The same list in every week. */
  quickAdds: QuickAdd[]
  /** The day it is where the server runs, to mark it. */
  today: string
  /**
   * The paste box, passed in rather than rendered here: it belongs in the
   * sidebar beside the week, but it is composed on the server and this
   * component owns the only layout that knows where that sidebar is.
   */
  importBox?: React.ReactNode
}) {
  const router = useRouter()
  // Tap-to-assign: the pick waiting for a slot. Touch has no drag.
  const [selected, setSelected] = useState<Pick | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  const weekStart = isoDate(week.weekStart)
  const selectedName =
    (selected?.kind === 'quick' ? quickAdds : week.pool).find((i) => i.id === selected?.id)?.name ??
    null

  // Every lane of every meal is a place something can go. With nobody in the
  // household there is still one lane, hence the floor of 1.
  // Snacks are extra, so a week without any is not short of a meal.
  const capacity = 7 * (MEALS.length - 1) * Math.max(members.length, 1)
  // A main and its side are one meal.
  const placed = daysOfWeek(week.weekStart)
    .flatMap((day) =>
      MEALS.filter((meal) => meal !== 'snack').flatMap((meal) =>
        [null, ...members.map((member) => member.id)].map((id) => week.slots[slotKey(day, meal, id)]),
      ),
    )
    .filter((entries) => entries !== undefined && entries.length > 0).length
  const tally = `${week.pool.length} ${week.pool.length === 1 ? 'item' : 'items'} \u00b7 ${placed} of ${capacity} meals planned`

  async function send(url: string, init: RequestInit, failure: string) {
    setError(null)
    const response = await fetch(url, init)
    if (!response.ok) {
      setError(failure)
      return
    }
    startTransition(() => router.refresh())
  }

  function assign(pick: Pick, date: Date, meal: string, memberId: string | null) {
    return send(
      '/api/plan/slots',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...pickBody(pick), date: isoDate(date), meal, memberId }),
      },
      'Could not put that on the calendar.',
    )
  }

  function move(slotId: string, date: Date, meal: string, memberId: string | null) {
    return send(
      `/api/plan/slots/${slotId}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ date: isoDate(date), meal, memberId }),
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

  /** Select it, or deselect it if it was already the selection. */
  function tapPick(pick: Pick) {
    setSelected((current) =>
      current?.kind === pick.kind && current.id === pick.id ? null : pick,
    )
  }

  /*
    Escape drops the selection from anywhere on the page. A selection is a
    mode -- every slot is armed while it holds -- and a mode needs one key
    that always leaves it, not just a second tap on the row that set it.
  */
  useEffect(() => {
    if (selected === null) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setSelected(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selected])

  /**
   * A slot: assign the selection if there is one, otherwise do nothing.
   *
   * The selection survives a tap while the item still has a serving spare, so
   * filling every lane of a dinner is one tap per person rather than a
   * re-select between each. It clears when the servings run out, because
   * tapping on with nothing left would quietly over-plan.
   */
  function tapSlot(date: Date, meal: Meal, memberId: string | null) {
    if (selected === null) return
    const pick = selected
    // A quick add never runs out, so it stays selected for the next day.
    if (pick.kind === 'quick') return void assign(pick, date, meal, memberId)
    const item = week.pool.find((i) => i.id === pick.id)
    // One more serving goes with this tap, so compare against used + 1.
    const exhausted =
      item === undefined ||
      // An untracked item has no count to run out of, so it behaves as it
      // always did: one tap, one placement, then deselect.
      item.servings === null ||
      item.servingsUsed + 1 >= item.servings
    if (exhausted) setSelected(null)
    void assign(pick, date, meal, memberId)
  }

  /**
   * "Everyone has this": one tap puts the selection in every lane of a meal.
   * Clears the selection, because there is nothing left to place it into on
   * that meal -- except a quick add, which is usually for several days.
   */
  function fillMeal(date: Date, meal: string) {
    if (selected === null) return
    const pick = selected
    if (pick.kind === 'item') setSelected(null)
    return send(
      '/api/plan/slots/fill',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...pickBody(pick), date: isoDate(date), meal }),
      },
      'Could not fill that meal.',
    )
  }

  function drop(date: Date, meal: string, memberId: string | null) {
    if (drag === null) return
    const current = drag
    setDrag(null)
    if (current.kind === 'slot') void move(current.id, date, meal, memberId)
    else void assign(current, date, meal, memberId)
  }

  return (
    <div className="space-y-4">
      {error && (
        <p className="text-[13px] text-(--color-alert)" role="alert">
          {error}
        </p>
      )}

      {/*
        Who the week is for, and how much of it is planned. The tally counts
        every lane: with three people a day holds nine meals, and a count that
        ignored that would read as nearly empty all week.
      */}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        {members.map((member) => (
          <span
            key={member.id}
            className="inline-flex items-center gap-1.5 text-[12px] text-(--color-ink)"
          >
            <MemberAvatar
              name={member.name}
              sortOrder={member.sortOrder}
              color={member.color}
              size="sm"
            />
            {member.name}
          </span>
        ))}
        <Link
          href="/settings#household"
          className="text-[12px] text-(--color-ink-2) underline underline-offset-2 transition-colors hover:text-(--color-accent)"
        >
          {members.length === 0 ? 'Add your household' : 'Edit household'}
        </Link>
        <span className="ml-auto text-[12px] text-(--color-ink-2)">{tally}</span>
      </div>

      {/*
        The week and the week's list sit side by side, not stacked: the cook
        reads their list while dragging from it onto days, and with the list
        below the week the early days scroll off the top of the screen exactly
        when they are needed. Below lg there is no room for two columns, so it
        stacks — week first, list under it.
      */}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_clamp(316px,22vw,460px)] xl:gap-8">
        <div className="min-w-0 space-y-4">
          {/*
            A card per day, so where one ends and the next begins is never in
            doubt. Inside it people are columns and meals are rows: reading down
            is one person's day, reading across is one meal, and each person's
            total closes the day at the foot of their column. On a phone the
            columns stack under each meal, with the person's circle beside them.
          */}
          <div className="flex flex-col gap-4">
            {daysOfWeek(week.weekStart).map((day) => (
              <DayCard
                key={isoDate(day)}
                day={day}
                today={isoDate(day) === today}
                past={isoDate(day) < today}
                week={week}
                lanes={lanesForDay(week, day, members)}
                household={members.length > 0}
                clearTo={planHref(planWindow)}
                fillName={selected !== null && members.length > 1 ? (selectedName ?? 'this') : null}
                armed={selected !== null}
                dragging={drag !== null}
                onFill={(meal) => void fillMeal(day, meal)}
                onTap={(meal, memberId) => tapSlot(day, meal, memberId)}
                onDrop={(meal, memberId) => drop(day, meal, memberId)}
                onEntryDragStart={(id) => setDrag({ kind: 'slot', id })}
                onEntryDragEnd={() => setDrag(null)}
              />
            ))}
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
        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-[calc(var(--nav-h)+1.5rem)]">
          <div>
            <h3 className="mb-2 text-[13px] font-semibold text-(--color-ink)">Add</h3>
            <RecipeSearch
              weekStart={weekStart}
              defaultServings={Math.max(members.length, 1)}
            />
          </div>

          <QuickAdds
            quickAdds={quickAdds}
            weekStart={weekStart}
            selected={selected?.kind === 'quick' ? selected.id : null}
            returnTo={planHref(planWindow)}
            onTap={(id) => tapPick({ kind: 'quick', id })}
            onDragStart={(id) => setDrag({ kind: 'quick', id })}
            onDragEnd={() => setDrag(null)}
          />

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
                // Fully planned rows drop to the bottom of their own group,
                // under a rule, so what is still to place reads as a short
                // list rather than something to scan past.
                const sorted = sortPoolRows(items)
                const firstPlanned = sorted.findIndex((i) => poolRowState(i).dimmed)
                return (
                  <div key={heading} role="presentation">
                    <h3 className="text-[13px] font-semibold text-(--color-ink)">{heading}</h3>
                    <ul role="presentation" className="mt-1 divide-y divide-(--color-border)">
                      {sorted.map((item, index) => (
                        <Fragment key={item.id}>
                          {index === firstPlanned && (
                            /*
                              A labelled rule rather than a second heading: the
                              rows below it are the same kind of thing, just
                              spent, so they stay in the group.
                            */
                            <li
                              role="presentation"
                              className="flex items-center gap-2 pt-2 pb-1"
                            >
                              <span className="h-0 flex-1 border-t border-dashed border-(--color-border)" />
                              <span className="text-[11px] uppercase tracking-[0.06em] text-(--color-ink-2)">
                                All planned
                              </span>
                              <span className="h-0 flex-1 border-t border-dashed border-(--color-border)" />
                            </li>
                          )}
                          <PoolRow
                            item={item}
                            selected={selected?.kind === 'item' && selected.id === item.id}
                            onTap={() => tapPick({ kind: 'item', id: item.id })}
                            onDragStart={() => setDrag({ kind: 'item', id: item.id })}
                            onDragEnd={() => setDrag(null)}
                          />
                        </Fragment>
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

/** One day: its meals down the side, its people across, and their totals last. */
function DayCard({
  day,
  today,
  past,
  week,
  lanes,
  household,
  clearTo,
  fillName,
  armed,
  dragging,
  onFill,
  onTap,
  onDrop,
  onEntryDragStart,
  onEntryDragEnd,
}: {
  day: Date
  today: boolean
  past: boolean
  week: PlanWeek
  lanes: Lane[]
  /** Somebody lives here, so the columns have names. */
  household: boolean
  clearTo: string
  /** What a whole meal can be filled with, while something is selected. */
  fillName: string | null
  /** There is a selection waiting, so a cell does something when tapped. */
  armed: boolean
  dragging: boolean
  onFill: (meal: Meal) => void
  onTap: (meal: Meal, memberId: string | null) => void
  onDrop: (meal: Meal, memberId: string | null) => void
  onEntryDragStart: (id: string) => void
  onEntryDragEnd: () => void
}) {
  const heading = dayHeading(day)
  const macrosOf = (lane: Lane) => week.macros[laneKey(day, lane.member?.id ?? null)]
  const row = 'grid grid-cols-1 sm:grid-cols-[84px_repeat(var(--lanes),minmax(0,1fr))]'

  return (
    <div
      data-date={isoDate(day)}
      role="group"
      aria-label={heading}
      style={{ '--lanes': lanes.length } as React.CSSProperties}
      className={cn(
        'overflow-hidden rounded-[11px] border bg-(--color-surface-hi)',
        today ? 'border-(--color-accent)' : 'border-(--color-border-hi)',
      )}
    >
      <div
        className={cn(
          'flex items-center gap-2.5 border-b px-3 py-1.5',
          today
            ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-ink)'
            : 'border-(--color-border-hi) bg-(--color-border)/60 text-(--color-ink)',
        )}
      >
        <h3 className="text-[15px] font-bold">
          {LONG_WEEKDAY.format(day)}
          <span className={cn('ml-2 text-[13px] font-medium', !today && 'text-(--color-ink-2)')}>
            {MONTH.format(day)} {DAY_NUM.format(day)}
          </span>
        </h3>
        {today && <span className="text-[12px] font-semibold">Today</span>}
        <span className={cn('ml-auto', today && 'rounded-[7px] bg-(--color-surface-hi)')}>
          <DeleteButton
            endpoint={`/api/plan/days/${isoDate(day)}`}
            redirectTo={clearTo}
            label="clear"
            confirmLabel={`Clear ${heading}`}
          />
        </span>
      </div>

      <div className={cn(past && 'opacity-75')}>
        {/* Whose column is whose. On a phone each cell says so itself. */}
        {household && (
          <div className={cn(row, 'hidden border-b border-(--color-border) sm:grid')} aria-hidden="true">
            <span />
            {lanes.map((lane) => (
              <span
                key={lane.key}
                className="min-w-0 border-l border-(--color-border) px-3 pt-1.5"
              >
                <LaneName lane={lane} className="pb-1.5" />
                {lane.member !== null && (
                  <span
                    className="block h-[3px] rounded-t-full"
                    style={{ backgroundColor: memberTone(lane.member).solid }}
                  />
                )}
              </span>
            ))}
          </div>
        )}

        {MEALS.map((meal) => (
          <div key={meal} className={cn(row, 'border-b border-(--color-border)')}>
            <div className="flex items-center gap-2 px-3 pt-2 sm:flex-col sm:items-start sm:gap-1 sm:py-2">
              <span className="text-[12px] font-semibold text-(--color-ink-2) capitalize">{meal}</span>
              {/* Everyone has this: one tap for the whole row. */}
              {fillName !== null && (
                <button
                  type="button"
                  className={cn(
                    'cursor-pointer rounded-[7px] border border-dashed border-(--color-accent) px-2 py-0.5',
                    'text-[11px] text-(--color-accent) transition-colors hover:bg-(--color-accent-soft)',
                  )}
                  aria-label={`Give everyone ${fillName} for ${heading} ${meal}`}
                  onClick={() => onFill(meal)}
                >
                  everyone
                </button>
              )}
            </div>
            {lanes.map((lane) => (
              <div key={lane.key} className="flex min-w-0 border-(--color-border) max-sm:items-start sm:border-l">
                {household && (
                  <span className="pt-2 pl-3 sm:hidden">
                    <LaneAvatar lane={lane} />
                  </span>
                )}
                <SlotCell
                  meal={meal}
                  entries={week.slots[slotKey(day, meal, lane.member?.id ?? null)] ?? []}
                  label={
                    lane.member === null ? `${heading} ${meal}` : `${heading} ${meal}, ${lane.member.name}`
                  }
                  armed={armed}
                  dragging={dragging}
                  onTap={() => onTap(meal, lane.member?.id ?? null)}
                  onDrop={() => onDrop(meal, lane.member?.id ?? null)}
                  onEntryDragStart={onEntryDragStart}
                  onEntryDragEnd={onEntryDragEnd}
                />
              </div>
            ))}
          </div>
        ))}

        {/* Only once there is something to add up. */}
        {lanes.some((lane) => macrosOf(lane) !== undefined) && (
          <div className={cn(row, 'bg-(--color-surface)')}>
            <span className="px-3 pt-2 text-[12px] font-semibold text-(--color-ink) sm:py-2">Day total</span>
            {lanes.map((lane) => (
              <div key={lane.key} className="min-w-0 border-(--color-border) px-3 py-2 sm:border-l">
                {household && macrosOf(lane) !== undefined && (
                  <LaneName lane={lane} className="mb-1 sm:hidden" />
                )}
                <LaneTotal
                  macros={macrosOf(lane)}
                  label={
                    lane.member === null ? `${heading} macros` : `${heading} macros, ${lane.member.name}`
                  }
                  goals={lane.member?.goals ?? null}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function LaneAvatar({ lane: { member } }: { lane: Lane }) {
  return (
    <MemberAvatar
      name={member?.name ?? '?'}
      sortOrder={member?.sortOrder ?? 0}
      color={member?.color}
      size="sm"
      unassigned={member === null}
    />
  )
}

function LaneName({ lane, className }: { lane: Lane; className?: string }) {
  return (
    <span className={cn('flex min-w-0 items-center gap-1.5', className)}>
      <LaneAvatar lane={lane} />
      <span
        className={cn(
          'min-w-0 truncate text-[13px]',
          lane.member === null ? 'text-(--color-ink-2) italic' : 'font-semibold text-(--color-ink)',
        )}
      >
        {lane.member?.name ?? 'Unassigned'}
      </span>
    </span>
  )
}

/**
 * What one person's day comes to. Whatever it leaves out is named, because a
 * total that is quietly short is worse than none.
 */
function LaneTotal({
  macros,
  label,
  goals,
}: {
  /** Undefined when nothing is planned. */
  macros: LaneMacros | undefined
  label: string
  /** Null for a lane that is nobody's. */
  goals: Macros | null
}) {
  if (macros === undefined) return null
  const { totals, gaps } = macros
  const compared = goals !== null && hasGoals(goals)
  return (
    <div role="note" aria-label={label} className="text-[12px] text-(--color-ink-2)">
      {compared && <GoalTotals totals={totals} goals={goals} />}
      {totals !== null && !compared && (
        <span className="font-medium text-(--color-ink)">&asymp; {formatMacros(totals)}</span>
      )}
      {gaps.length > 0 && (
        <span className={cn(compared && 'mt-1.5 block')}>
          {totals !== null && !compared && ' · '}
          {totals === null ? 'No macros: ' : 'Partial: '}
          {gaps.map((gap) => `${gap.name} (${gap.reason})`).join(', ')}
        </span>
      )}
    </div>
  )
}

/** One person's meal: a drop target and a tap target. */
function SlotCell({
  meal,
  entries,
  label,
  armed,
  dragging,
  onTap,
  onDrop,
  onEntryDragStart,
  onEntryDragEnd,
}: {
  meal: string
  entries: SlotEntry[]
  /** Spoken label: the day, the meal, and whose lane it is. */
  label: string
  /** There is a selection waiting, so the cell does something when tapped. */
  armed: boolean
  dragging: boolean
  onTap: () => void
  onDrop: () => void
  onEntryDragStart: (id: string) => void
  onEntryDragEnd: () => void
}) {
  return (
    /*
      The whole slot is the tap target, entries included: a <button> may not
      wrap the entries' own Remove buttons, so this carries the role by hand,
      keyboard included.
    */
    <div
      data-meal={meal}
      className={cn(
        'min-h-[36px] min-w-0 flex-1 transition-colors',
        // The slot only does something when there is a selection to drop into
        // it, so it only looks clickable then.
        armed
          ? 'cursor-pointer outline-1 -outline-offset-3 outline-(--color-accent) outline-dashed hover:bg-(--color-accent-soft)'
          : 'cursor-default',
        dragging && 'outline-1 -outline-offset-3 outline-(--color-border-hi) outline-dashed',
      )}
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={(event) => {
        // A tap on an entry's own controls is not a tap on the slot; a tap
        // anywhere else in it is.
        if ((event.target as HTMLElement).closest('button, select') !== null) return
        onTap()
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onTap()
      }}
      onDragOver={(event) => {
        // Without preventDefault the browser refuses the drop.
        if (dragging) event.preventDefault()
      }}
      onDrop={(event) => {
        event.preventDefault()
        onDrop()
      }}
    >
      <ul className="px-1.5 py-1">
        {entries.map((entry) => (
          <li
            key={entry.id}
            className={cn(
              'group flex items-start gap-1 rounded-[6px] pl-1.5',
              // The dish is what the meal is; what goes beside it is quieter.
              entry.kind === 'quick'
                ? 'text-[13px] text-(--color-ink-2)'
                : 'text-[14px] font-medium text-(--color-ink)',
              // Grab, not pointer: this moves between slots.
              'cursor-grab active:cursor-grabbing',
              'hover:bg-(--color-surface)',
            )}
            draggable
            onDragStart={() => onEntryDragStart(entry.id)}
            onDragEnd={onEntryDragEnd}
          >
            {/* A long title wraps inside the slot instead of widening it;
                break-words catches the one-word names too long for the
                column. */}
            {/* Plain text while something waits for a slot: the tap is then for
                the slot. Not draggable itself, so the entry is what moves. */}
            {entry.recipeHref !== null && !armed ? (
              <Link
                href={entry.recipeHref}
                draggable={false}
                className="min-w-0 break-words py-0.5 underline-offset-2 hover:text-(--color-accent) hover:underline"
              >
                {entry.name}
              </Link>
            ) : (
              <span className="min-w-0 break-words py-0.5">{entry.name}</span>
            )}
            <span className="ml-auto flex shrink-0 items-center">
              <Portion key={entry.servings} id={entry.id} name={entry.name} servings={entry.servings} />
              <span className={QUIET}>
                <RemoveButton endpoint={`/api/plan/slots/${entry.id}`} name={entry.name} compact />
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * The serving meter: one pip per serving, filled for the ones already on the
 * calendar. Past the cap the pips are dropped and the text carries it alone --
 * twelve dots is a count nobody reads anyway.
 */
function ServingMeter({ state }: { state: ReturnType<typeof poolRowState> }) {
  const { pips, status } = state
  const total = pips.filled + pips.empty
  if (total === 0) return null

  return (
    <span className="inline-flex items-center gap-[3px]" aria-hidden="true">
      {Array.from({ length: pips.filled }, (_, i) => (
        <span
          key={`filled-${i}`}
          className={cn(
            'h-[7px] w-[7px] rounded-full',
            // An over-planned pip is the warning colour; a fully planned row
            // has made its point by going grey, so its pips go quiet too.
            status === 'over'
              ? 'bg-(--color-alert)'
              : status === 'planned'
                ? 'bg-(--color-ink-3)'
                : 'bg-(--color-accent)',
          )}
        />
      ))}
      {Array.from({ length: pips.empty }, (_, i) => (
        <span
          key={`empty-${i}`}
          className="h-[7px] w-[7px] rounded-full border border-(--color-border-hi)"
        />
      ))}
    </span>
  )
}

/**
 * Groceries are not plannable — they are what the week is cooked from, so
 * they carry neither a drag handle nor a select button, and no servings.
 *
 * A plannable row is two lines: the name with its Remove, then the meter, the
 * servings control and where the item came from.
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
  const plannable = isPlannable(item.kind)
  const state = poolRowState(item)

  return (
    <li
      className={cn(
        'py-1.5 text-[14px]',
        // Only the plannable rows go anywhere, so only they offer the grab.
        plannable
          ? 'cursor-grab active:cursor-grabbing hover:bg-(--color-surface-hi)'
          : 'cursor-default',
        // The selection is waiting for a slot: tinted, and outlined so it
        // still reads when the row below is tinted by a hover.
        selected && 'bg-(--color-accent-soft)/50 shadow-[inset_0_0_0_1px_var(--color-accent)]',
      )}
      /* The wrapping <ul> is presentational, so the row states the role itself. */
      role="listitem"
      data-item-id={item.id}
      data-state={plannable ? state.status : undefined}
      draggable={plannable}
      onDragStart={plannable ? onDragStart : undefined}
      onDragEnd={plannable ? onDragEnd : undefined}
    >
      <div className="flex items-center gap-2">
        {plannable ? (
          <button
            className={cn(
              'min-w-0 cursor-pointer text-left transition-colors hover:text-(--color-accent)',
              // Struck through and dimmed once every serving is placed: the
              // row is still there to drag, it just has nothing left to give.
              state.dimmed
                ? 'text-(--color-ink-3) line-through'
                : 'text-(--color-ink)',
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
          <span className="min-w-0 text-(--color-ink)">{item.name}</span>
        )}
        {/* Groceries keep their ×N: servings replaced it only for the things
            that get planned. */}
        {!plannable && item.quantity !== null && (
          <span className="text-[13px] text-(--color-ink-2)">&times;{item.quantity}</span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {item.recipeHref !== null && (
            <Link
              href={item.recipeHref}
              draggable={false}
              aria-label={`Open ${item.name}`}
              className="rounded-[5px] p-1 text-(--color-ink-2) transition-colors hover:text-(--color-accent)"
            >
              <BookOpen size={14} aria-hidden />
            </Link>
          )}
          <RemoveButton endpoint={`/api/plan/items/${item.id}`} name={item.name} />
        </span>
      </div>

      {plannable && (
        <div className="mt-0.5 flex flex-wrap items-center gap-2">
          <ServingMeter state={state} />
          <span
            className={cn(
              'text-[12px]',
              state.status === 'over' ? 'text-(--color-alert)' : 'text-(--color-ink-2)',
            )}
          >
            {state.text}
          </span>
          <span className={cn(state.dimmed && 'opacity-55')}>
            <ServingsStepper item={item} />
          </span>
          <span className="ml-auto text-[12px] text-(--color-ink-2)">{item.source}</span>
        </div>
      )}
      {!plannable && (
        <div className="mt-0.5 flex items-center">
          <span className="ml-auto text-[12px] text-(--color-ink-2)">{item.source}</span>
        </div>
      )}
    </li>
  )
}
