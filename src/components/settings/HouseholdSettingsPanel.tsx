'use client'

import { useRef, useState } from 'react'
import { ChevronDown, ChevronUp, GripVertical, Users } from 'lucide-react'
import { button, card, field } from '@/components/ui'
import { cn } from '@/lib/utils'
import { Outcome } from './SettingsParts'
import MemberColor from './MemberColor'
import type { Member } from '@/lib/db/household-shared'
import MemberGoals from './MemberGoals'

/**
 * The people the cook plans for. With nobody here the planner keeps one slot
 * per meal, which is how the Plan page behaved before lanes existed -- so an
 * empty household is a working state, not a setup step to get through.
 */
export function HouseholdSettingsPanel({ initial }: { initial: Member[] }) {
  const [members, setMembers] = useState(initial)
  const [adding, setAdding] = useState('')
  const [confirming, setConfirming] = useState<string | null>(null)
  /**
   * The row being dragged, and the gap it is currently hovering over.
   *
   * The id is held in a ref as well as in state: the drop handler needs it
   * synchronously, and a drag that starts and ends inside one batch of events
   * would read the state from a render that has not happened yet. State drives
   * the dimming and the indicator; the ref drives the write.
   */
  const [dragging, setDragging] = useState<string | null>(null)
  const draggingId = useRef<string | null>(null)
  const [dropIndex, setDropIndex] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  /** Re-reads the list after a change, so counts and order come from the server. */
  async function refresh() {
    const response = await fetch('/api/household')
    if (!response.ok) return
    setMembers((await response.json()) as Member[])
  }

  async function send(url: string, init: RequestInit, failure: string): Promise<boolean> {
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      const response = await fetch(url, init)
      if (!response.ok) {
        setError(failure)
        return false
      }
      await refresh()
      return true
    } catch {
      setError(failure)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function add() {
    const name = adding.trim()
    if (name === '') return
    const ok = await send(
      '/api/household',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      },
      'That person could not be added.',
    )
    if (ok) {
      setAdding('')
      setStatus(`${name} joined the household.`)
    }
  }

  /** Names save on blur. A blank name reverts rather than storing nothing. */
  async function rename(member: Member, next: string) {
    const name = next.trim()
    if (name === '' || name === member.name) {
      setMembers((current) =>
        current.map((m) => (m.id === member.id ? { ...m, name: member.name } : m)),
      )
      return
    }
    await send(
      `/api/household/${member.id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      },
      'That name could not be saved.',
    )
  }

  /**
   * Drops the dragged member at `toIndex`. The up/down buttons stay the
   * supported path -- this is the mouse shortcut for the same thing.
   */
  async function dropAt(toIndex: number) {
    const id = draggingId.current
    draggingId.current = null
    setDragging(null)
    setDropIndex(null)
    if (id === null) return
    const from = members.findIndex((m) => m.id === id)
    // Dropping a row onto its own edges is a no-op, not a one-place move.
    if (from === -1 || toIndex === from || toIndex === from + 1) return
    // The index the row lands on shifts down by one once it is lifted out.
    const target = toIndex > from ? toIndex - 1 : toIndex
    await send(
      `/api/household/${id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ toIndex: target }),
      },
      'That could not be moved.',
    )
  }

  async function move(member: Member, direction: 'up' | 'down') {
    await send(
      `/api/household/${member.id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ move: direction }),
      },
      'That could not be moved.',
    )
  }

  async function remove(member: Member) {
    setConfirming(null)
    const ok = await send(
      `/api/household/${member.id}`,
      { method: 'DELETE' },
      'That person could not be removed.',
    )
    if (ok) setStatus(`${member.name} left the household.`)
  }

  return (
    // Named by its heading so it is a landmark the panel can be addressed by:
    // an unnamed <section> is not exposed as a region at all.
    <section
      className={cn(card, 'space-y-5 p-6')}
      id="household"
      aria-labelledby="household-heading"
    >
      <div className="space-y-1">
        <h2 className="text-[17px] font-semibold text-(--color-ink)" id="household-heading">
          Household
        </h2>
        <p className="text-[13px] text-(--color-ink-2)">
          Everyone you plan meals for. The Plan page gives each person their own lane in every
          meal, so a week can feed people differently. With daily goals set, recipes are suggested to
          fit them and the Plan page shows how close each day comes. Tap a circle to change its color.
        </p>
      </div>

      {members.length === 0 ? (
        <p className="rounded-[9px] border border-dashed border-(--color-border) p-4 text-[13px] text-(--color-ink-2)">
          No one added yet, so the planner keeps one slot per meal. Add the people you cook for
          and each meal splits into a lane each.
        </p>
      ) : (
        <ul className="divide-y divide-(--color-border)">
          {members.map((member, index) => (
            <li
              key={member.id}
              className={cn('relative py-2.5', dragging === member.id && 'opacity-45')}
              /*
                The row is the draggable, not the grip: a drag that only starts
                on a 16px icon is a drag most people miss. The grip says where
                to aim; anywhere on the row works.
              */
              draggable={!busy}
              onDragStart={() => {
                draggingId.current = member.id
                setDragging(member.id)
              }}
              onDragEnd={() => {
                draggingId.current = null
                setDragging(null)
                setDropIndex(null)
              }}
              onDragOver={(event) => {
                if (draggingId.current === null) return
                // Without preventDefault the browser refuses the drop.
                event.preventDefault()
                // Past the halfway line the row is being aimed at the gap
                // below, which is how a list drag is expected to read.
                const box = event.currentTarget.getBoundingClientRect()
                const below = event.clientY > box.top + box.height / 2
                setDropIndex(below ? index + 1 : index)
              }}
              onDrop={(event) => {
                event.preventDefault()
                // Measured here rather than read from dropIndex: that state is
                // set in onDragOver and may not have been applied yet when the
                // drop lands, which would file the row against the previous
                // gap. dropIndex drives the indicator only.
                const box = event.currentTarget.getBoundingClientRect()
                const below = event.clientY > box.top + box.height / 2
                void dropAt(below ? index + 1 : index)
              }}
            >
              {/* Where it would land, drawn in the gap it would land in. */}
              {dragging !== null && dropIndex === index && (
                <span
                  aria-hidden
                  className="absolute inset-x-0 -top-px h-0.5 rounded-full bg-(--color-accent)"
                />
              )}
              {dragging !== null && dropIndex === index + 1 && index === members.length - 1 && (
                <span
                  aria-hidden
                  className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-(--color-accent)"
                />
              )}
              <div className="flex items-center gap-2.5">
                {/*
                  A handle hint, not the control: the row itself is draggable,
                  and the up and down buttons beside it are the path that works
                  from the keyboard. aria-hidden so it is not announced as an
                  interactive thing that cannot be reached.
                */}
                <GripVertical
                  size={16}
                  aria-hidden
                  className="shrink-0 cursor-grab text-(--color-ink-2)"
                />
                <MemberColor
                  member={member}
                  busy={busy}
                  onSave={(color) =>
                    void send(
                      `/api/household/${member.id}`,
                      {
                        method: 'PATCH',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify({ color }),
                      },
                      'That color could not be saved.',
                    )
                  }
                />
                <input
                  className={cn(field, 'min-w-0 flex-1 py-1.5')}
                  defaultValue={member.name}
                  aria-label={`Name for ${member.name}`}
                  disabled={busy}
                  // Selecting text in the field must not drag the row.
                  draggable
                  onDragStart={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                  }}
                  onBlur={(event) => void rename(member, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur()
                    if (event.key === 'Escape') {
                      event.currentTarget.value = member.name
                      event.currentTarget.blur()
                    }
                  }}
                />
                <button
                  type="button"
                  className={cn(button({ variant: 'ghost', size: 'sm' }), 'px-2')}
                  aria-label={`Move ${member.name} up`}
                  disabled={busy || index === 0}
                  onClick={() => void move(member, 'up')}
                >
                  <ChevronUp size={16} aria-hidden />
                </button>
                <button
                  type="button"
                  className={cn(button({ variant: 'ghost', size: 'sm' }), 'px-2')}
                  aria-label={`Move ${member.name} down`}
                  disabled={busy || index === members.length - 1}
                  onClick={() => void move(member, 'down')}
                >
                  <ChevronDown size={16} aria-hidden />
                </button>
                <button
                  type="button"
                  className={cn(button({ variant: 'ghost', size: 'sm' }))}
                  aria-label={`Remove ${member.name}`}
                  disabled={busy}
                  onClick={() => setConfirming(confirming === member.id ? null : member.id)}
                >
                  Remove
                </button>
              </div>

              <MemberGoals
                member={member}
                busy={busy}
                onSave={(goals) =>
                  send(
                    `/api/household/${member.id}`,
                    {
                      method: 'PATCH',
                      headers: { 'content-type': 'application/json' },
                      body: JSON.stringify({ goals }),
                    },
                    'Those goals could not be saved.',
                  )
                }
              />

              {/*
                The confirmation names the consequence rather than asking "are
                you sure": the meals coming off the calendar are the part the
                cook cannot see from here.
              */}
              {confirming === member.id && (
                <div className="mt-2 rounded-[9px] border border-(--color-alert) bg-(--color-alert-soft) p-3">
                  <p className="text-[13px] text-(--color-ink)">
                    {member.slotCount === 0
                      ? `${member.name} has nothing planned, so nothing comes off the calendar.`
                      : `${member.name}'s ${member.slotCount} planned ${
                          member.slotCount === 1 ? 'meal comes' : 'meals come'
                        } off the calendar, and those servings go back to the week's list.`}
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      className={cn(button({ size: 'sm' }), 'bg-(--color-alert)')}
                      disabled={busy}
                      onClick={() => void remove(member)}
                    >
                      {`Remove ${member.name}`}
                    </button>
                    <button
                      type="button"
                      className={cn(button({ variant: 'ghost', size: 'sm' }))}
                      onClick={() => setConfirming(null)}
                    >
                      Keep
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Enter submits: adding three people in a row should not need the mouse. */}
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          className={cn(field, 'min-w-0 flex-1 py-1.5')}
          placeholder="Add a person"
          aria-label="Name of the person to add"
          value={adding}
          disabled={busy}
          onChange={(event) => setAdding(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            void add()
          }}
        />
        <button
          type="button"
          className={cn(button({ size: 'sm' }))}
          disabled={busy || adding.trim() === ''}
          onClick={() => void add()}
        >
          <Users size={16} aria-hidden />
          Add
        </button>
      </div>

      <Outcome error={error} status={status} />
    </section>
  )
}
