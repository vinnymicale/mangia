import { cn } from '@/lib/utils'
import { compareToGoals } from '@/lib/plan/goals'
import { MACRO_LABELS, type Macros } from '@/lib/plan/macros'

const amount = (value: number) => Math.round(value).toLocaleString('en-US')

/** A day's totals beside what the person is aiming for. */
export default function GoalTotals({ totals, goals }: { totals: Macros | null; goals: Macros }) {
  return (
    <div className="@container">
      <ul className="grid grid-cols-3 gap-x-2 gap-y-2 @min-[360px]:grid-cols-[1.35fr_1.1fr_1.1fr_1fr_1fr]">
        {compareToGoals(totals, goals).map(({ key, total, goal, text, warn }) => (
          <li key={key} className="tnum min-w-0 text-[12px] leading-snug">
            <span className="block text-(--color-ink-2)">{MACRO_LABELS[key]} </span>
            <span className="block text-(--color-ink)">
              <span className="text-[14px] font-semibold">{amount(total)}</span>
              <span className="text-[11px]">
                {' / '}
                {amount(goal)}
                {key !== 'kcal' && ' g'}{' '}
              </span>
            </span>
            <span className={cn('block', warn ? 'text-(--color-alert)' : 'text-(--color-ink-2)')}>{text}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
