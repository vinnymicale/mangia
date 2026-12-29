'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Heart } from 'lucide-react'
import { button, field } from '@/components/ui'
import { cn } from '@/lib/utils'

/** Marks a week as a favorite and names it, so it can be found again. */
export default function WeekDetails({
  weekStart,
  label,
  favorite,
  name,
}: {
  weekStart: string
  /** "Dec 28", to tell the weeks' controls apart. */
  label: string
  favorite: boolean
  name: string | null
}) {
  const router = useRouter()
  const [draft, setDraft] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [pending, startTransition] = useTransition()

  function save(patch: { favorite?: boolean; name?: string }) {
    startTransition(async () => {
      const response = await fetch(`/api/plan/weeks/${weekStart}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      }).catch(() => null)
      setFailed(!response?.ok)
      if (!response?.ok) return
      setDraft(null)
      router.refresh()
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <button
        type="button"
        aria-pressed={favorite}
        aria-label={`Favorite week of ${label}`}
        title={favorite ? 'Favorite week' : 'Mark as a favorite week'}
        disabled={pending}
        className="flex size-8 cursor-pointer items-center justify-center rounded-full text-(--color-ink-2) transition-colors hover:bg-(--color-accent-soft) hover:text-(--color-accent)"
        onClick={() => save({ favorite: !favorite })}
      >
        <Heart
          className={cn('size-4', favorite && 'fill-(--color-accent) text-(--color-accent)')}
          aria-hidden
        />
      </button>
      {draft === null ? (
        <button
          type="button"
          className={cn(button({ variant: 'ghost', size: 'sm' }), 'px-2', name && 'text-(--color-ink)')}
          aria-label={name ? `Rename ${name}` : `Name week of ${label}`}
          onClick={() => setDraft(name ?? '')}
        >
          {name ?? 'Name this week'}
        </button>
      ) : (
        <form
          className="flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault()
            save({ name: draft })
          }}
        >
          <input
            className={cn(field, 'w-48 px-2.5 py-1 text-[13px]')}
            aria-label={`Name for week of ${label}`}
            placeholder="Easy week"
            maxLength={80}
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setDraft(null)
            }}
          />
          <button className={button({ variant: 'secondary', size: 'sm' })} disabled={pending}>
            Save name
          </button>
        </form>
      )}
      {failed && (
        <span className="text-[12px] text-(--color-alert)" role="alert">
          Could not save that.
        </span>
      )}
    </div>
  )
}
