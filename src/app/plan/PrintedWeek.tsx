import type { PlanWeek } from '@/lib/db/plan'
import { daysOfWeek, isoDay, monthDay } from '@/lib/plan/dates'
import { isPlannable } from '@/lib/plan/servings'
import { printedMeal } from './printed'
import { MEALS } from './window'

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })

/**
 * The week on paper: a sheet for the fridge, with days down the side and meals
 * across. The board is mostly controls, so this stands in for it when printing.
 */
export default function PrintedWeek({
  week,
  members,
}: {
  week: PlanWeek
  members: { id: string; name: string }[]
}) {
  const unplaced = week.pool.filter((item) => isPlannable(item.kind) && item.servingsUsed === 0)
  return (
    <div className="print-week" data-printed-week={isoDay(week.weekStart)}>
      <h2 className="mb-3 text-[20pt] leading-tight font-bold">
        Week of {monthDay(week.weekStart)}
        {week.name !== null && <span className="ml-3 text-[13pt] font-normal">{week.name}</span>}
      </h2>
      <table className="w-full table-fixed border-collapse text-[10.5pt] leading-snug">
        <thead>
          <tr>
            <th className="w-[13%]">
              <span className="sr-only">Day</span>
            </th>
            {MEALS.map((meal) => (
              <th key={meal} scope="col" className="px-2 pb-1 text-left font-semibold capitalize">
                {meal}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {daysOfWeek(week.weekStart).map((day) => (
            <tr key={isoDay(day)} className="break-inside-avoid border-t border-[#999] align-top">
              <th scope="row" className="py-2 pr-2 text-left font-bold">
                {WEEKDAY.format(day)}
                <span className="block text-[9pt] font-normal">{monthDay(day)}</span>
              </th>
              {MEALS.map((meal) => (
                <td key={meal} className="border-l border-[#ccc] px-2 py-2">
                  <ul className="space-y-1">
                    {printedMeal(week, day, meal, members).map(({ name, side, who }) => (
                      <li key={`${side}:${name}`} className={side ? 'text-[9pt]' : 'font-medium'}>
                        {name}
                        {who !== '' && <span className="text-[9pt] font-normal text-[#555]"> {who}</span>}
                      </li>
                    ))}
                  </ul>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {unplaced.length > 0 && (
        <p className="mt-3 text-[10pt]">
          <span className="font-semibold">Not on a day yet:</span>{' '}
          {unplaced.map((item) => item.name).join(', ')}
        </p>
      )}
    </div>
  )
}
