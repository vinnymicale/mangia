import Link from 'next/link'
import { button, field, label } from '@/components/ui'
import { planHref, type PlanWindow } from './window'

const DAY_MS = 86_400_000

/**
 * A plain GET form: the window lives in the URL, so it is shareable and the
 * back button works without any client state.
 */
export default function WindowForm({ window }: { window: PlanWindow }) {
  const previous = {
    from: new Date(window.from.getTime() - 7 * DAY_MS),
    weeks: window.weeks + 1,
  }

  return (
    <div className="flex flex-wrap items-end gap-4">
      <form method="get" action="/plan" className="flex flex-wrap items-end gap-3">
        <div>
          <label className={label} htmlFor="from">
            From
          </label>
          <input
            className={field}
            type="date"
            id="from"
            name="from"
            defaultValue={window.from.toISOString().slice(0, 10)}
          />
        </div>
        <div>
          <label className={label} htmlFor="weeks">
            Weeks
          </label>
          <input
            className={field}
            type="number"
            id="weeks"
            name="weeks"
            min={1}
            max={12}
            defaultValue={window.weeks}
          />
        </div>
        <button className={button({ variant: 'secondary' })} type="submit">
          Show
        </button>
      </form>
      <Link
        className="pb-2 text-[13px] text-(--color-ink-2) underline hover:text-(--color-ink)"
        href={planHref(previous)}
      >
        Show previous week
      </Link>
    </div>
  )
}
