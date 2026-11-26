import { cn } from '@/lib/utils'
import { PageTitle, card } from '@/components/ui'
import { listPlanWeeks, slotKey, type PlanWeek, type PoolItem } from '@/lib/db/plan'
import { daysOfWeek } from '@/lib/plan/dates'
import { parsePlanWindow, MEALS } from './window'
import WindowForm from './WindowForm'
import ImportBox from './ImportBox'

export const dynamic = 'force-dynamic'

const WEEK_OF = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})
const DAY_HEAD = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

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

function PoolRow({ item }: { item: PoolItem }) {
  return (
    <li
      className="flex items-center gap-2 py-1.5 text-[14px]"
      draggable={item.kind !== 'grocery'}
      data-item-id={item.id}
    >
      <span className="text-(--color-ink)">{item.name}</span>
      {item.quantity !== null && (
        <span className="text-[13px] text-(--color-ink-2)">×{item.quantity}</span>
      )}
      <span className="ml-auto text-[12px] text-(--color-ink-2)">{item.source}</span>
    </li>
  )
}

function Calendar({ week }: { week: PlanWeek }) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-7">
      {daysOfWeek(week.weekStart).map((day) => (
        <div key={isoDate(day)} data-date={isoDate(day)} className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-(--color-ink)">
              {DAY_HEAD.format(day)}
            </h3>
          </div>
          {MEALS.map((meal) => {
            const entries = week.slots[slotKey(day, meal)] ?? []
            return (
              <div
                key={meal}
                data-meal={meal}
                className="min-h-14 rounded-[9px] border border-(--color-border) p-2"
              >
                <div className="text-[11px] uppercase tracking-[0.06em] text-(--color-ink-2)">
                  {meal}
                </div>
                <ul className="mt-1 space-y-1">
                  {entries.map((entry) => (
                    <li key={entry.id} className="text-[13px] text-(--color-ink)">
                      {entry.name}
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; weeks?: string }>
}) {
  const window = parsePlanWindow(await searchParams, new Date())
  const weeks = await listPlanWeeks(window.from, window.weeks)

  return (
    <div className="space-y-12">
      <PageTitle lede="Plan the week's recipes and meals, then drop them onto a day.">
        Plan
      </PageTitle>

      <WindowForm window={window} />

      {weeks.map((week) => (
        <section key={isoDate(week.weekStart)} className="space-y-4">
          <h2 className="text-[17px] font-semibold text-(--color-ink)">
            Week of {WEEK_OF.format(week.weekStart)}
          </h2>

          <div className={cn(card, 'p-4')}>
            <Calendar week={week} />
          </div>

          <div className={cn(card, 'p-4')}>
            <ImportBox weekStart={isoDate(week.weekStart)} />
          </div>

          <div className={cn(card, 'p-4')}>
            {week.pool.length === 0 ? (
              <p className="text-(--color-ink-2)">Nothing in this week&rsquo;s list yet.</p>
            ) : (
              <div className="space-y-4">
                {GROUPS.map(({ heading, kinds }) => {
                  const items = week.pool.filter((i) => kinds.includes(i.kind))
                  if (items.length === 0) return null
                  return (
                    <div key={heading}>
                      <h3 className="text-[13px] font-semibold text-(--color-ink)">{heading}</h3>
                      <ul className="mt-1 divide-y divide-(--color-border)">
                        {items.map((item) => (
                          <PoolRow key={item.id} item={item} />
                        ))}
                      </ul>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </section>
      ))}
    </div>
  )
}
