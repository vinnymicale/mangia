'use client'

import { useState } from 'react'
import { button, field } from '@/components/ui'
import type { Member } from '@/lib/db/household-shared'
import { hasGoals } from '@/lib/plan/goals'
import { formatMacros, macroFieldLabel, MACRO_KEYS, type MacroKey, type Macros } from '@/lib/plan/macros'
import { cn } from '@/lib/utils'

/** One person's daily goals: a line that opens into a form. */
export default function MemberGoals({
  member,
  busy,
  onSave,
}: {
  member: Member
  busy: boolean
  /** Resolves to whether it was saved. */
  onSave: (goals: Macros) => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [amounts, setAmounts] = useState<Record<MacroKey, string>>(() => toText(member.goals))

  async function save() {
    const goals = Object.fromEntries(
      // Blank and zero both mean no goal for that one.
      MACRO_KEYS.map((key) => [key, Number(amounts[key]) || null]),
    ) as Macros
    if (await onSave(goals)) setOpen(false)
  }

  return (
    <div
      className="mt-1 pl-6.5"
      // Selecting text in here must not drag the row it sits in.
      draggable
      onDragStart={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      <div className="flex flex-wrap items-center gap-x-2 text-[13px] text-(--color-ink-2)">
        <span className="tnum">
          {hasGoals(member.goals) ? `Daily goals: ${formatMacros(member.goals)}` : 'No daily goals'}
        </span>
        <button
          type="button"
          className={button({ variant: 'ghost', size: 'sm' })}
          aria-expanded={open}
          aria-label={`${hasGoals(member.goals) ? 'Edit' : 'Set'} goals for ${member.name}`}
          onClick={() => {
            setAmounts(toText(member.goals))
            setOpen((was) => !was)
          }}
        >
          {hasGoals(member.goals) ? 'Edit' : 'Set goals'}
        </button>
      </div>
      {open && (
        <form
          className="mt-1 mb-2 space-y-3 rounded-[9px] border border-(--color-border) p-3"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {MACRO_KEYS.map((key) => (
              <div key={key}>
                <label className="text-[12px] text-(--color-ink)" htmlFor={`${member.id}-${key}`}>
                  {macroFieldLabel(key)}
                </label>
                <input
                  className={cn(field, 'px-2.5 py-1.5 text-[14px]')}
                  id={`${member.id}-${key}`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={20000}
                  step="any"
                  value={amounts[key]}
                  onChange={(event) => setAmounts((prior) => ({ ...prior, [key]: event.target.value }))}
                />
              </div>
            ))}
          </div>
          <p className="text-[12px] text-(--color-ink-2)">For one day. Leave any blank to not track it.</p>
          <div className="flex gap-1">
            <button className={button({ size: 'sm' })} disabled={busy}>
              Save goals
            </button>
            <button
              type="button"
              className={button({ variant: 'ghost', size: 'sm' })}
              onClick={() => setOpen(false)}
            >
              Close
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

function toText(goals: Macros): Record<MacroKey, string> {
  return Object.fromEntries(
    MACRO_KEYS.map((key) => [key, goals[key] === null ? '' : String(goals[key])]),
  ) as Record<MacroKey, string>
}
