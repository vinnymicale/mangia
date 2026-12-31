import { cn } from '@/lib/utils'
import { PageTitle, card } from '@/components/ui'
import { listPlanWeeks } from '@/lib/db/plan'
import { listMembers } from '@/lib/db/household'
import { listQuickAdds } from '@/lib/db/quickAdds'
import { calendarDay, startOfWeek, weekLabel, weekStartsBetween } from '@/lib/plan/dates'
import { parsePlanWindow, planHref } from './window'
import { DeleteButton } from '@/components/DeleteButton'
import { PrintButton } from '@/components/PrintButton'
import PrintedWeek from './PrintedWeek'
import WindowForm from './WindowForm'
import ImportBox from './ImportBox'
import PastWeeks from './PastWeeks'
import PlanBoard from './PlanBoard'
import WeekDetails from './WeekDetails'

export const dynamic = 'force-dynamic'

const WEEK_OF = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

/** How far ahead a past week can be copied. */
const COPY_WEEKS = 5

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; weeks?: string }>
}) {
  const today = new Date()
  const window = parsePlanWindow(await searchParams, today)
  const [weeks, members, quickAdds] = await Promise.all([
    listPlanWeeks(window.from, window.weeks),
    listMembers(),
    listQuickAdds(),
  ])
  const days = window.weeks * 7
  // Where a past week can be copied to. This week comes first, as the default.
  const targets = weekStartsBetween(startOfWeek(today), COPY_WEEKS).map((start) => ({
    value: isoDate(start),
    label: weekLabel(start, today) ?? `Week of ${WEEK_OF.format(start)}`,
  }))

  return (
    <>
      <div className="space-y-12 print:hidden">
        <PageTitle
          lede="Plan the week's recipes and meals, then drop them onto a day."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <PrintButton />
              <DeleteButton
                endpoint={`/api/plan/slots?from=${isoDate(window.from)}&weeks=${window.weeks}`}
                redirectTo={planHref(window)}
                label="Clear all planned days"
                confirmLabel={`Clear ${days} days`}
              />
            </div>
          }
        >
          Plan
        </PageTitle>

        <PastWeeks targets={targets} />

        <WindowForm window={window} />

        {weeks.map((week) => {
          const heading = `week-${isoDate(week.weekStart)}`
          const label = weekLabel(week.weekStart, today)
          return (
            <section key={isoDate(week.weekStart)} className="space-y-4" aria-labelledby={heading}>
              {/*
                The date is the heading and the label sits beside it: with two
                or more weeks on the page, "This week" is what the eye looks
                for, but it is only meaningful next to the date it names.
              */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2
                  className="flex flex-wrap items-baseline gap-2 text-[17px] font-semibold text-(--color-ink)"
                  id={heading}
                >
                  Week of {WEEK_OF.format(week.weekStart)}
                  {label !== null && (
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                        'uppercase tracking-[0.06em]',
                        label === 'This week'
                          ? 'bg-(--color-accent-soft) text-(--color-accent)'
                          : 'text-(--color-ink-2)',
                      )}
                    >
                      {label}
                    </span>
                  )}
                </h2>
                <WeekDetails
                  weekStart={isoDate(week.weekStart)}
                  label={WEEK_OF.format(week.weekStart)}
                  favorite={week.favorite}
                  name={week.name}
                />
              </div>

              <div className={cn(card, 'p-4')}>
                <PlanBoard
                  week={week}
                  window={window}
                  members={members}
                  quickAdds={quickAdds}
                  today={isoDate(calendarDay(today))}
                  importBox={<ImportBox key="import" weekStart={isoDate(week.weekStart)} />}
                />
              </div>
            </section>
          )
        })}
      </div>
      {/* Ctrl-P gets this too, not only the button. */}
      <div className="print-card hidden print:block">
        {weeks.map((week) => (
          <PrintedWeek key={isoDate(week.weekStart)} week={week} members={members} />
        ))}
      </div>
    </>
  )
}
