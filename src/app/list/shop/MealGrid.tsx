'use client'

import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { cellKey, COOKED, type MealCell, type Room } from '@/lib/plan/meals'
import type { PreplanPerson } from './PreplanRows'

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export interface GridCell extends MealCell {
  /** Gone by already. */
  over: boolean
  room: Room
  /** What is there, for the cell to say. */
  names: string[]
  on: boolean
}

const title = (meal: string) => meal[0].toUpperCase() + meal.slice(1)

/** The week's meals, to tick the ones that need a recipe. What is planned shows in its place. */
export default function MealGrid({
  cells,
  people,
  onChange,
}: {
  cells: GridCell[]
  people: PreplanPerson[]
  onChange: (cells: GridCell[], on: boolean) => void
}) {
  const canTick = (cell: GridCell) => !cell.over && cell.room.lanes.length > 0
  /** Who a recipe there would be for, when that is not everybody. */
  const partOf = (cell: GridCell) =>
    cell.room.lanes.length < people.length
      ? people.filter((person) => cell.room.lanes.includes(person.id)).map((person) => person.name)
      : []

  return (
    <div className="px-6 pb-5">
      <div aria-hidden className="grid grid-cols-[4.5rem_repeat(7,minmax(0,1fr))] gap-1 text-center text-[12px] text-(--color-ink-2)">
        <span />
        {DAYS.map((day) => (
          <span key={day}>{day[0]}</span>
        ))}
      </div>
      {COOKED.map((meal) => {
        const row = cells.filter((cell) => cell.meal === meal)
        const coming = row.filter((cell) => !cell.over)
        const free = row.filter(canTick)
        const all = free.length > 0 && free.every((cell) => cell.on)
        const planned = new Map<string, string[]>()
        for (const cell of coming) {
          if (cell.on) continue
          for (const name of cell.names) planned.set(name, [...(planned.get(name) ?? []), DAYS[cell.day].slice(0, 3)])
        }
        return (
          <div key={meal} role="group" aria-label={`${title(meal)} recipes`} className="mt-1">
            <div className="grid grid-cols-[4.5rem_repeat(7,minmax(0,1fr))] gap-1">
              <button
                type="button"
                className="cursor-pointer truncate rounded-[7px] text-left text-[13px] font-medium hover:text-(--color-accent) disabled:cursor-not-allowed disabled:opacity-40"
                aria-label={`${title(meal)}, every day`}
                aria-pressed={all}
                disabled={free.length === 0}
                onClick={() => onChange(free, !all)}
              >
                {title(meal)}
              </button>
              {row.map((cell) => {
                const some = partOf(cell)
                const label = [
                  `${title(meal)}, ${DAYS[cell.day]}`,
                  cell.names.length > 0 ? `planned: ${cell.names.join(', ')}` : null,
                  canTick(cell) && some.length > 0 ? `recipe for ${some.join(' and ')}` : null,
                ].filter((part) => part !== null).join(', ')
                return (
                  <button
                    key={cellKey(cell)}
                    type="button"
                    aria-label={label}
                    title={label}
                    aria-pressed={cell.on}
                    disabled={!canTick(cell)}
                    onClick={() => onChange([cell], !cell.on)}
                    className={cn(
                      'flex h-10 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[6px] border px-0.5 transition-colors disabled:cursor-not-allowed',
                      cell.on
                        ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-ink)'
                        : cell.names.length > 0 && !cell.over
                          ? 'border-transparent bg-(--color-surface-hi) text-(--color-ink-2)'
                          : 'border-(--color-border-hi) text-(--color-ink-2)',
                      !cell.on && canTick(cell) && 'hover:border-(--color-ink)',
                      cell.over && 'opacity-40',
                    )}
                  >
                    {cell.on ? (
                      <>
                        <Check className="size-4 shrink-0" aria-hidden />
                        {some.length > 0 && (
                          <span className="max-w-full truncate text-[10px] leading-tight max-sm:hidden">{some.join(', ')}</span>
                        )}
                      </>
                    ) : (
                      cell.names.length > 0 &&
                      !cell.over && (
                        <>
                          <span className="line-clamp-2 text-[10px] leading-tight max-sm:hidden">{cell.names[0]}</span>
                          <span className="size-1.5 rounded-full bg-(--color-ink-2) sm:hidden" />
                        </>
                      )
                    )}
                  </button>
                )
              })}
            </div>
            {/* No room for names in the cells of a phone. */}
            {planned.size > 0 && (
              <p className="mt-1 mb-2 pl-[4.75rem] text-[12px] text-(--color-ink-2) sm:hidden">
                {[...planned].map(([name, days]) => `${name}: ${days.length === 7 ? 'every day' : days.join(', ')}`).join('. ')}
              </p>
            )}
          </div>
        )
      })}
      {cells.some((cell) => cell.on && partOf(cell).length > 0) && (
        <p className="mt-2 text-[12px] text-(--color-ink-2)">
          Where somebody has something else, the recipe is for whoever does not.
        </p>
      )}
    </div>
  )
}
