import Link from 'next/link'
import { cn } from '@/lib/utils'

const TABS = [
  { key: 'list', href: '/list', label: 'List' },
  { key: 'flyer', href: '/list/flyer', label: 'Flyer' },
] as const

/** Switches between the shopping list and the flyer it is filled from. */
export function ListTabs({ current }: { current: (typeof TABS)[number]['key'] }) {
  return (
    <nav aria-label="Shopping" className="mb-6 flex gap-5 border-b border-(--color-border)">
      {TABS.map(({ key, href, label }) => (
        <Link
          key={key}
          href={href}
          aria-current={key === current ? 'page' : undefined}
          className={cn(
            '-mb-px border-b-2 px-1 pb-2.5 text-[15px] font-semibold transition-colors',
            key === current
              ? 'border-(--color-accent) text-(--color-accent)'
              : 'border-transparent text-(--color-ink-2) hover:text-(--color-ink)',
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  )
}
