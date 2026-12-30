'use client'

import { useRef, useState } from 'react'
import { X } from 'lucide-react'
import { MemberAvatar } from '@/components/MemberAvatar'
import { button, field } from '@/components/ui'
import { MEALS, type Meal } from '@/app/plan/window'
import { cn } from '@/lib/utils'
import { NOBODY, type PreplanRow } from '@/lib/plan/preplan'
import { DAYS } from './MealGrid'

export type DraftRow = PreplanRow & { key: string }

export interface PreplanPerson {
  id: string
  name: string
  sortOrder: number
  color: string | null
}

export interface PreplanOption {
  kind: 'quick' | 'recipe'
  id: string
  name: string
  /** Where a quick add usually goes. */
  meals: Meal[]
}

/** As many as can be read at a glance. The rest are a word away. */
const SHOWN = 8

const title = (meal: Meal) => meal[0].toUpperCase() + meal.slice(1)

/** The things decided for a week: what, at which meal, and who has it when. */
export default function PreplanRows({
  rows,
  onChange,
  people,
  options,
  firstDay,
}: {
  rows: DraftRow[]
  onChange: (rows: DraftRow[]) => void
  people: PreplanPerson[]
  options: PreplanOption[]
  firstDay: number
}) {
  const [query, setQuery] = useState('')
  const made = useRef(0)

  const lanes = people.length === 0 ? [NOBODY] : people.map((person) => person.id)
  const coming = DAYS.map((_, day) => day).filter((day) => day >= firstDay)
  const typed = query.trim()
  const words = typed.toLowerCase().split(/\s+/)
  const taken = new Set(rows.flatMap((row) => [row.quickAddId, row.recipeId]))
  const free = options.filter((option) => !taken.has(option.id))
  const found = free.filter((option) => words.every((word) => option.name.toLowerCase().includes(word)))
  const usual = free.filter((option) => option.kind === 'quick' && option.meals.includes('breakfast'))

  const change = (key: string, patch: Partial<DraftRow>) =>
    onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)))

  function add(option: PreplanOption | null) {
    const quick = option?.kind === 'quick'
    made.current += 1
    onChange([
      ...rows,
      {
        key: `new-${made.current}`,
        itemId: null,
        was: null,
        quickAddId: quick ? option.id : null,
        recipeId: option?.kind === 'recipe' ? option.id : null,
        name: option?.name ?? typed,
        meal: quick ? (option.meals[0] ?? 'breakfast') : 'dinner',
        // A quick add is mostly a habit. Anything else is for a day or two.
        cells: Object.fromEntries(lanes.map((lane) => [lane, quick ? coming : []])),
      },
    ])
    setQuery('')
  }

  return (
    <div>
      {rows.length > 0 && (
        <ul aria-label="Already planned" className="border-t border-(--color-border) divide-y divide-(--color-border)">
          {rows.map((row) => {
            const none = Object.values(row.cells).every((days) => days.length === 0)
            return (
              <li key={row.key} aria-label={row.name} className="px-6 py-3.5">
                <div className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 text-sm font-semibold">{row.name}</p>
                  <select
                    aria-label={`Meal for ${row.name}`}
                    className={cn(field, 'w-auto cursor-pointer px-2 py-1 text-[13px]')}
                    value={row.meal}
                    onChange={(event) => change(row.key, { meal: event.target.value as Meal })}
                  >
                    {MEALS.map((meal) => (
                      <option key={meal} value={meal}>
                        {title(meal)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={cn(button({ variant: 'ghost', size: 'sm' }), 'px-2')}
                    aria-label={`Take out ${row.name}`}
                    onClick={() => onChange(rows.filter((other) => other !== row))}
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </div>
                <div className="mt-2 space-y-1.5">
                  {lanes.map((lane) => {
                    const person = people.find((one) => one.id === lane)
                    const who = person?.name ?? 'Everyone'
                    const days = row.cells[lane] ?? []
                    const all = coming.every((day) => days.includes(day))
                    const set = (next: number[]) =>
                      change(row.key, { cells: { ...row.cells, [lane]: next } })
                    return (
                      <div key={lane} role="group" aria-label={who} className="flex items-center gap-3">
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[7px] py-1 text-left text-[13px] font-medium hover:text-(--color-accent) sm:max-w-40"
                          aria-label={`${who}, every day`}
                          aria-pressed={all}
                          onClick={() => {
                            const past = days.filter((day) => day < firstDay)
                            set(all ? past : [...past, ...coming])
                          }}
                        >
                          {person && (
                            <MemberAvatar
                              name={person.name}
                              sortOrder={person.sortOrder}
                              color={person.color}
                              size="sm"
                            />
                          )}
                          <span className="truncate">{who}</span>
                        </button>
                        <div className="flex gap-1">
                          {DAYS.map((name, day) => {
                            const on = days.includes(day)
                            return (
                              <button
                                key={name}
                                type="button"
                                aria-label={`${who}, ${name}`}
                                title={name}
                                aria-pressed={on}
                                disabled={day < firstDay}
                                onClick={() => set(on ? days.filter((other) => other !== day) : [...days, day])}
                                className={cn(
                                  'size-7 cursor-pointer rounded-[6px] border text-[12px] font-semibold transition-colors',
                                  'disabled:cursor-not-allowed disabled:opacity-40',
                                  on
                                    ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-ink)'
                                    : 'border-(--color-border-hi) text-(--color-ink-2) hover:border-(--color-ink)',
                                )}
                              >
                                {name[0]}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
                {(none || row.quickAddId !== null) && (
                  <p className="mt-1.5 text-[12px] text-(--color-ink-2)">
                    {row.quickAddId !== null
                      ? none
                        ? 'Nobody has it this week.'
                        : 'Only on the days ticked here. Tap a name for the whole week.'
                      : row.recipeId !== null
                        ? 'No day ticked, so it goes wherever there is room.'
                        : 'Tick the days it is on.'}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <div className={cn('px-6 py-4', rows.length > 0 && 'border-t border-(--color-border)')}>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (typed !== '') add(null)
          }}
        >
          <input
            type="search"
            autoComplete="off"
            maxLength={120}
            className={cn(field, 'min-w-0 flex-1 py-1.5')}
            aria-label="Add something planned"
            placeholder="Quick add, recipe, or “Dinner out”"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {typed !== '' && <button className={button({ variant: 'secondary', size: 'sm' })}>Add as typed</button>}
        </form>
        {typed !== '' && found.length > 0 && (
          <ul aria-label="Found" className="mt-2 divide-y divide-(--color-border)">
            {found.slice(0, SHOWN).map((option) => (
              <li key={option.id}>
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-baseline justify-between gap-3 py-2 text-left text-sm hover:text-(--color-accent)"
                  onClick={() => add(option)}
                >
                  <span className="min-w-0">{option.name}</span>
                  <span className="shrink-0 text-[12px] text-(--color-ink-2)">
                    {option.kind === 'quick' ? 'Quick add' : 'Recipe'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {typed === '' && usual.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-(--color-ink-2)">For breakfast:</span>
            {usual.slice(0, 4).map((option) => (
              <button
                key={option.id}
                type="button"
                className={cn(button({ variant: 'secondary', size: 'sm' }), 'px-2.5 py-1')}
                aria-label={`Add ${option.name}`}
                onClick={() => add(option)}
              >
                {option.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
