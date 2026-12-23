'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { button } from '@/components/ui'

/**
 * Puts a recipe in the week through the route the Plan board uses, so there is
 * one record of the choice and it shows on both screens.
 */
export default function AddRecipe({
  week,
  recipe,
  picked = false,
}: {
  week: string
  recipe: { id: string; title: string; servings: number | null }
  picked?: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [pending, startTransition] = useTransition()

  async function add() {
    setBusy(true)
    setFailed(false)
    try {
      const response = await fetch('/api/plan/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          weekStart: week,
          name: recipe.title,
          kind: 'recipe',
          source: 'mangia',
          recipeId: recipe.id,
          servings: recipe.servings,
        }),
      })
      if (!response.ok) throw new Error()
      startTransition(() => router.refresh())
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <span className="flex shrink-0 items-center gap-2">
      {failed && (
        <span className="text-[12px] text-(--color-alert)" role="alert">
          Could not add that.
        </span>
      )}
      <button
        type="button"
        className={button({ variant: 'secondary', size: 'sm' })}
        aria-label={picked ? `${recipe.title} is in this week` : `Add ${recipe.title}`}
        disabled={picked || busy || pending}
        onClick={() => void add()}
      >
        {picked ? 'Added' : 'Add'}
      </button>
    </span>
  )
}
