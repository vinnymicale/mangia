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
import GoalBars from './GoalBars'
import type { Member } from '@/lib/db/household-shared'
import { poolRowState, sortPoolRows, isPlannable } from '@/lib/plan/servings'
import { MEALS, planHref, type PlanWindow } from './window'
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
 * One row of slots inside a day. A member's lane, or the unassigned lane --
 * which has no member and is shown only on days that still have slots in it.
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
  // Above the people, not below: it is a leftover to clear, and burying it
  // under three lanes is how it gets forgotten.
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
  importBox,
}: {
  week: PlanWeek
  window: PlanWindow
  /** The household, in lane order. Empty is a working state, not a gap. */
  members: Member[]
  /** The same list in every week. */
  quickAdds: QuickAdd[]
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
  const capacity = 7 * MEALS.length * Math.max(members.length, 1)
  // A main and its side are one meal.
  const placed = Object.values(week.slots).filter((entries) => entries.length > 0).length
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
  function tapSlot(date: Date, meal: string, memberId: string | null) {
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
            <MemberAvatar name={member.name} sortOrder={member.sortOrder} size="sm" />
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
            One row per day, not one column: seven day columns are ~135px each on
            a laptop, which breaks "Creamy Mushroom + Greens Fusilli" over five
            lines. As rows, the date sits in a narrow left gutter and the three
            meals share the remaining width, however wide the window is, and the
            week still reads top-to-bottom. Below sm there is no room for four
            columns, so a day stacks: heading, then its three meals.
          */}
          <div className="flex flex-col">
            {/*
              The meal names only need saying once, above the columns. The
              grid has to match a lane's: the date gutter, then the chip
              gutter when there is a household, then the three meals.
            */}
            <div
              className={cn(
                'mb-2 hidden gap-2.5 sm:grid',
                members.length > 0
                  ? 'sm:grid-cols-[92px_74px_repeat(3,minmax(0,1fr))]'
                  : 'sm:grid-cols-[92px_repeat(3,minmax(0,1fr))]',
              )}
              aria-hidden="true"
            >
              <span />
              {members.length > 0 && <span />}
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
                    'grid grid-cols-1 items-start gap-2.5 py-2.5',
                    'sm:grid-cols-[92px_minmax(0,1fr)]',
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

                  {/*
                    The lanes of a day, stacked. The three meal columns live
                    inside each lane rather than wrapping them, so adding a
                    person adds a row and never widens a column -- the whole
                    reason the date sits in a gutter of its own.
                  */}
                  <div className="flex min-w-0 flex-col gap-1.5">
                    {/*
                      "Everyone has this", one row of buttons per day, shown
                      only while something is selected. Above the lanes rather
                      than inside one, because it acts on the whole column.
                      Hidden with nobody in the household: filling one lane is
                      what tapping it already does.
                    */}
                    {selected !== null && members.length > 1 && (
                      <div
                        className={cn(
                          'hidden gap-2.5 sm:grid',
                          'sm:grid-cols-[74px_repeat(3,minmax(0,1fr))]',
                        )}
                      >
                        <span className="text-[11px] text-(--color-ink-2)">everyone</span>
                        {MEALS.map((meal) => (
                          <button
                            key={meal}
                            type="button"
                            className={cn(
                              'cursor-pointer rounded-[7px] border border-dashed',
                              'border-(--color-accent) px-2 py-0.5 text-[11px]',
                              'text-(--color-accent) transition-colors',
                              'hover:bg-(--color-accent-soft)',
                            )}
                            aria-label={`Give everyone ${selectedName ?? 'this'} for ${heading} ${meal}`}
                            onClick={() => void fillMeal(day, meal)}
                          >
                            fill {meal}
                          </button>
                        ))}
                      </div>
                    )}
                    {lanesForDay(week, day, members).map((lane) => (
                      <div
                        key={lane.key}
                        className={cn(
                          // items-stretch so the three meals of one lane share
                          // a floor: a wrapped recipe name in dinner should
                          // raise the whole lane, not leave breakfast short.
                          'grid min-w-0 grid-cols-1 items-stretch gap-2.5',
                          members.length > 0
                            ? 'sm:grid-cols-[74px_repeat(3,minmax(0,1fr))]'
                            : 'sm:grid-cols-[repeat(3,minmax(0,1fr))]',
                        )}
                      >
                        {/*
                          With nobody in the household there is one lane and no
                          chip: the board reads exactly as it did before lanes.
                        */}
                        {members.length > 0 && (
                          <div className="flex items-center gap-1.5 sm:pt-1">
                            <MemberAvatar
                              name={lane.member?.name ?? '?'}
                              sortOrder={lane.member?.sortOrder ?? 0}
                              size="sm"
                              unassigned={lane.member === null}
                            />
                            <span
                              className={cn(
                                'min-w-0 truncate text-[12px]',
                                lane.member === null
                                  ? 'text-(--color-ink-2) italic'
                                  : 'text-(--color-ink)',
                              )}
                            >
                              {lane.member?.name ?? 'Unassigned'}
                            </span>
                          </div>
                        )}
                        {MEALS.map((meal) => (
                          <SlotCell
                            key={meal}
                            meal={meal}
                            entries={week.slots[slotKey(day, meal, lane.member?.id ?? null)] ?? []}
                            label={
                              lane.member === null
                                ? `${heading} ${meal}`
                                : `${heading} ${meal}, ${lane.member.name}`
                            }
                            armed={selected !== null}
                            dragging={drag !== null}
                            onTap={() => tapSlot(day, meal, lane.member?.id ?? null)}
                            onDrop={() => drop(day, meal, lane.member?.id ?? null)}
                            onEntryDragStart={(id) => setDrag({ kind: 'slot', id })}
                            onEntryDragEnd={() => setDrag(null)}
                          />
                        ))}
                        <LaneTotal
                          macros={week.macros[laneKey(day, lane.member?.id ?? null)]}
                          label={
                            lane.member === null
                              ? `${heading} macros`
                              : `${heading} macros, ${lane.member.name}`
                          }
                          household={members.length > 0}
                          goals={lane.member?.goals ?? null}
                        />
                      </div>
                    ))}
                  </div>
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

/**
 * What one person's day comes to, under their meals. Whatever it leaves out is
 * named, because a total that is quietly short is worse than none.
 */
function LaneTotal({
  macros,
  label,
  household,
  goals,
}: {
  /** Undefined when nothing is planned. */
  macros: LaneMacros | undefined
  label: string
  /** There is a name column to stay clear of. */
  household: boolean
  /** Null for a lane that is nobody's. */
  goals: Macros | null
}) {
  if (macros === undefined) return null
  const { totals, gaps } = macros
  const compared = goals !== null && hasGoals(goals)
  return (
    <div
      role="note"
      aria-label={label}
      className={cn(
        '-mt-1 text-[12px] text-(--color-ink-2)',
        household ? 'sm:col-start-2 sm:col-end-[-1]' : 'sm:col-span-full',
      )}
    >
      {compared && <GoalBars totals={totals} goals={goals} />}
      {totals !== null && !compared && (
        <span className="font-medium text-(--color-ink)">&asymp; {formatMacros(totals)}</span>
      )}
      {gaps.length > 0 && (
        <span>
          {totals !== null && !compared && ' · '}
          {totals === null ? 'No macros: ' : 'Partial: '}
          {gaps.map((gap) => `${gap.name} (${gap.reason})`).join(', ')}
        </span>
      )}
    </div>
  )
}

/**
 * One lane's cell for one meal: a drop target and a tap target.
 *
 * Its own component because a day now renders N lanes x 3 meals of these, and
 * the handlers it needs are the same every time -- only the lane differs.
 */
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
        'rounded-[9px] border border-(--color-border) transition-colors',
        // Shallower than the single-lane board: a day is N rows now, and at
        // 64px a three-person week does not fit on a screen.
        'min-h-[38px]',
        // The slot only does something when there is a selection to drop into
        // it, so it only looks clickable then.
        armed
          ? 'cursor-pointer border-dashed border-(--color-accent) hover:bg-(--color-accent-soft)'
          : 'cursor-default',
        dragging && 'border-dashed border-(--color-border-hi)',
      )}
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={(event) => {
        // A tap on an entry's own Remove button is not a tap on the slot; a
        // tap anywhere else in it is.
        if ((event.target as HTMLElement).closest('button') !== null) return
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
      {/* The column header above the week says the meal once, but it is hidden
          on the stacked phone layout and invisible to the row that scrolled
          past it, so each slot keeps its own label. */}
      <span className="block px-2 pt-1.5 text-[11px] uppercase tracking-[0.06em] text-(--color-ink-2) sm:sr-only">
        {meal}
      </span>
      <ul className="space-y-1 px-2 pb-1.5 sm:pt-1.5">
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
            <span className="ml-auto">
              <RemoveButton endpoint={`/api/plan/slots/${entry.id}`} name={entry.name} />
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
