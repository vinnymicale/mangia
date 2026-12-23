import Link from 'next/link'
import { cn } from '@/lib/utils'

/** Pages that share one place in the menu, by the group they belong to. */
const GROUPS = {
  Recipes: [
    { href: '/', label: 'All recipes' },
    { href: '/pantry', label: 'What can I make?' },
  ],
  Shopping: [
    { href: '/list', label: 'List' },
    { href: '/list/flyer', label: 'Flyer' },
  ],
  Settings: [
    { href: '/settings', label: 'General' },
    { href: '/staples', label: 'Staples & tags' },
    { href: '/ingredients', label: 'Ingredients' },
  ],
} as const

type Group = keyof typeof GROUPS

/** Switches between the pages of one menu entry. */
export function PageTabs<G extends Group>({
  group,
  current,
}: {
  group: G
  current: (typeof GROUPS)[G][number]['href']
}) {
  return (
    <nav aria-label={group} className="mb-6 flex gap-5 border-b border-(--color-border)">
      {GROUPS[group].map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={href === current ? 'page' : undefined}
          className={cn(
            '-mb-px border-b-2 px-1 pb-2.5 text-[15px] font-semibold transition-colors',
            href === current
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
