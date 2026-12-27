'use client'

import { startTransition, useOptimistic } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Heart } from 'lucide-react'
import { cn } from '@/lib/utils'
import { button, field } from '@/components/ui'
import { Select } from '@/components/Select'

const SORTS = [
  { value: 'recent', label: 'Recently added' },
  { value: 'title', label: 'Title' },
  { value: 'time', label: 'Total time' },
  { value: 'cooked', label: 'Last cooked' },
]

export interface RecipeFilterValue {
  /** A recipe has to carry all of these. */
  tags: string[]
  sort: string
  /** As typed; empty for no limit. */
  maxMinutes: string
  /** '1' for favorites only, empty for everything. */
  favorites: string
}

/** The Recipes page's filters, kept in its URL. */
export function BrowseControls({ tags }: { tags: string[] }) {
  const router = useRouter()
  const params = useSearchParams()

  // Shown at once rather than when the page comes back, so a second tag tapped
  // straight after the first adds to it instead of replacing it.
  const [value, setValue] = useOptimistic<RecipeFilterValue>({
    tags: params.getAll('tag'),
    sort: params.get('sort') ?? 'recent',
    maxMinutes: params.get('maxMinutes') ?? '',
    favorites: params.get('favorites') ?? '',
  })

  function change(patch: Partial<RecipeFilterValue>) {
    const next = { ...value, ...patch }
    const query = new URLSearchParams(next.tags.map((tag) => ['tag', tag]))
    if (next.sort !== 'recent') query.set('sort', next.sort)
    if (next.maxMinutes !== '') query.set('maxMinutes', next.maxMinutes)
    if (next.favorites !== '') query.set('favorites', next.favorites)
    startTransition(() => {
      setValue(next)
      router.push(query.size === 0 ? '/' : `/?${query.toString()}`)
    })
  }

  return (
    <RecipeFilters
      tags={tags}
      value={value}
      onChange={change}
      className="mb-7 xl:flex xl:items-start xl:justify-between xl:gap-8 xl:space-y-0"
    />
  )
}

/** Tag, sort and time, the same wherever recipes are chosen from. */
export function RecipeFilters({
  tags,
  value: { tags: active, sort, maxMinutes, favorites },
  onChange,
  compact = false,
  className,
}: {
  tags: string[]
  value: RecipeFilterValue
  onChange: (patch: Partial<RecipeFilterValue>) => void
  /** Tags in a dropdown, where a wall of chips would push the results away. */
  compact?: boolean
  className?: string
}) {
  return (
    <div className={cn('space-y-3', className)}>
      {/* Tags are the filter people reach for most, so they get the whole row
          as one-tap chips rather than being buried in a dropdown. Choosing
          several narrows to the recipes that have them all. */}
      {!compact && (
        <div className="flex flex-wrap gap-[7px]">
          <TagChip on={active.length === 0} onClick={() => onChange({ tags: [] })}>
            All
          </TagChip>
          {tags.map((tag) => {
            const on = active.includes(tag)
            return (
              <TagChip
                key={tag}
                on={on}
                onClick={() =>
                  onChange({ tags: on ? active.filter((name) => name !== tag) : [...active, tag] })
                }
              >
                {tag}
              </TagChip>
            )
          })}
        </div>
      )}

      {/* Sort and time cap have no chip equivalent -- they are ranges and
          orderings, not membership -- so they stay as a quieter second row,
          or at the far end of the first where there is room. */}
      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        <button
          type="button"
          aria-pressed={favorites === '1'}
          onClick={() => onChange({ favorites: favorites === '1' ? '' : '1' })}
          className={button({ variant: favorites === '1' ? 'primary' : 'secondary', size: 'sm' })}
        >
          <Heart className={cn('size-3.5', favorites === '1' && 'fill-current')} aria-hidden />
          Favorites
        </button>
        {compact && (
          <Select
            label="Tag"
            options={[{ value: '', label: 'Any' }, ...tags.map((tag) => ({ value: tag, label: tag }))]}
            value={active[0] ?? ''}
            onChange={(value) => onChange({ tags: value === '' ? [] : [value] })}
          />
        )}
        <Select
          label="Sort by"
          options={SORTS}
          value={sort}
          onChange={(sort) => onChange({ sort })}
        />
        <label>
          <span className="sr-only">Maximum minutes</span>
          <input
            aria-label="Maximum minutes"
            inputMode="numeric"
            placeholder="Max minutes"
            className={cn(field, 'w-32 py-2 text-sm')}
            defaultValue={maxMinutes}
            onBlur={(event) => {
              const typed = event.target.value.trim()
              if (typed !== maxMinutes) onChange({ maxMinutes: typed })
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
          />
        </label>
      </div>
    </div>
  )
}

function TagChip({ on, onClick, children }: {
  on: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'rounded-full border px-3.5 py-[5px] text-[11px] font-semibold tracking-[0.06em] uppercase transition-colors',
        on
          ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-ink)'
          : 'border-(--color-border) text-(--color-ink-2) hover:border-(--color-accent) hover:text-(--color-accent)',
      )}
    >
      {children}
    </button>
  )
}
