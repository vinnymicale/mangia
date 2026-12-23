'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Heart } from 'lucide-react'
import { button } from '@/components/ui'
import { cn } from '@/lib/utils'

/** Marks a recipe as a favorite, or takes the mark off. */
export function FavoriteButton({
  recipe,
  favorite: saved,
  compact = false,
}: {
  recipe: { id: string; title: string }
  favorite: boolean
  /** Only the heart, for the corner of a recipe card. */
  compact?: boolean
}) {
  const router = useRouter()
  const [favorite, setFavorite] = useState(saved)
  const [seen, setSeen] = useState(saved)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  if (seen !== saved) {
    setSeen(saved)
    setFavorite(saved)
  }

  async function toggle() {
    const next = !favorite
    setFavorite(next)
    setBusy(true)
    setFailed(false)
    try {
      const response = await fetch(`/api/recipes/${recipe.id}/favorite`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ favorite: next }),
      })
      if (!response.ok) throw new Error()
      router.refresh()
    } catch {
      setFavorite(!next)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      aria-pressed={favorite}
      aria-label={compact ? `Favorite ${recipe.title}` : undefined}
      title={failed ? 'Could not save that. Try again.' : undefined}
      disabled={busy}
      onClick={() => void toggle()}
      className={
        compact
          ? 'flex size-9 cursor-pointer items-center justify-center rounded-full text-(--color-ink-2) transition-colors hover:bg-(--color-accent-soft) hover:text-(--color-accent)'
          : button({ variant: 'ghost', size: 'lg' })
      }
    >
      <Heart
        className={cn('size-4', favorite && 'fill-(--color-accent) text-(--color-accent)')}
        aria-hidden
      />
      {!compact && <span aria-live="polite">{failed ? 'Try again' : 'Favorite'}</span>}
    </button>
  )
}
