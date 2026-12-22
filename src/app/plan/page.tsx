import Link from 'next/link'
import { cn } from '@/lib/utils'
import { PageTitle, button, card } from '@/components/ui'
import { listPlanWeeks } from '@/lib/db/plan'
import { listMembers } from '@/lib/db/household'
import { weekLabel } from '@/lib/plan/dates'
import { parsePlanWindow, planHref } from './window'
import { DeleteButton } from '@/components/DeleteButton'
import WindowForm from './WindowForm'
import ImportBox from './ImportBox'
import PlanBoard from './PlanBoard'

export const dynamic = 'force-dynamic'

const WEEK_OF = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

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
  const [weeks, members] = await Promise.all([
    listPlanWeeks(window.from, window.weeks),
    listMembers(),
  ])
  const days = window.weeks * 7

  return (
    <div className="space-y-12">
      <PageTitle
        lede="Plan the week's recipes and meals, then drop them onto a day."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Link className={button({ variant: 'ghost', size: 'sm' })} href="/flyer">
              Store flyer
            </Link>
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
              <Link
                className="ml-auto font-sans text-[13px] font-semibold tracking-normal text-(--color-accent) underline-offset-2 hover:underline"
                href={`/plan/shop?week=${isoDate(week.weekStart)}`}
              >
                Plan this week&rsquo;s shop
              </Link>
            </h2>

            <div className={cn(card, 'p-4')}>
              <PlanBoard
                week={week}
                window={window}
                members={members}
                importBox={<ImportBox weekStart={isoDate(week.weekStart)} />}
              />
            </div>
          </section>
        )
      })}
    </div>
  )
}
