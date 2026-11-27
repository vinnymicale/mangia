import { cn } from '@/lib/utils'
import { PageTitle, card } from '@/components/ui'
import { listPlanWeeks } from '@/lib/db/plan'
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
  const window = parsePlanWindow(await searchParams, new Date())
  const weeks = await listPlanWeeks(window.from, window.weeks)
  const days = window.weeks * 7

  return (
    <div className="space-y-12">
      <PageTitle
        lede="Plan the week's recipes and meals, then drop them onto a day."
        action={
          <DeleteButton
            endpoint={`/api/plan/slots?from=${isoDate(window.from)}&weeks=${window.weeks}`}
            redirectTo={planHref(window)}
            label="Clear all planned days"
            confirmLabel={`Clear ${days} days`}
          />
        }
      >
        Plan
      </PageTitle>

      <WindowForm window={window} />

      {weeks.map((week) => {
        const heading = `week-${isoDate(week.weekStart)}`
        return (
          <section key={isoDate(week.weekStart)} className="space-y-4" aria-labelledby={heading}>
            <h2 className="text-[17px] font-semibold text-(--color-ink)" id={heading}>
              Week of {WEEK_OF.format(week.weekStart)}
            </h2>

            <div className={cn(card, 'p-4')}>
              <PlanBoard week={week} window={window} />
            </div>

            <div className={cn(card, 'p-4')}>
              <ImportBox weekStart={isoDate(week.weekStart)} />
            </div>
          </section>
        )
      })}
    </div>
  )
}
