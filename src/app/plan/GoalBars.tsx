import { cn } from '@/lib/utils'
import { compareToGoals } from '@/lib/plan/goals'
import { MACRO_LABELS, type Macros } from '@/lib/plan/macros'

const amount = (value: number) => Math.round(value).toLocaleString('en-US')

/** A day's totals beside what the person is aiming for. */
export default function GoalBars({ totals, goals }: { totals: Macros | null; goals: Macros }) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-2 py-1 sm:grid-cols-[1.25fr_1.15fr_1.1fr_1fr_1fr]">
      {compareToGoals(totals, goals).map(({ key, total, goal, status, text, warn }) => (
        <li key={key} className="tnum min-w-0 text-[12px] leading-snug">
          <span className="block text-(--color-ink)">
            <span className="font-medium">{MACRO_LABELS[key]}</span> {amount(total)} / {amount(goal)}
            {key !== 'kcal' && ' g'}
          </span>
          <span
            aria-hidden
            className="my-1 block h-1.5 overflow-hidden rounded-full bg-(--color-border)"
          >
            <span
              className={cn(
                'block h-full rounded-full',
                warn ? 'bg-(--color-alert)' : status === 'under' ? 'bg-(--color-ink-3)' : 'bg-(--color-accent)',
              )}
              style={{ width: `${Math.min(100, (total / goal) * 100)}%` }}
            />
          </span>
          <span className={warn ? 'text-(--color-alert)' : 'text-(--color-ink-2)'}>{text}</span>
        </li>
      ))}
    </ul>
  )
}
