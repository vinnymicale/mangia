'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Select, type SelectOption } from '@/components/Select'
import { button, card } from '@/components/ui'
import { formatTimes } from '@/lib/scale'
import { cn } from '@/lib/utils'

export interface ListRecipe {
  id: string
  title: string
  times: number
  /** The week it is already planned for, as "Dec 21", from this week on. */
  plannedFor: string | null
}

/**
 * Sends the list's recipes to a week on the Plan page, to be dropped onto days
 * there. One already planned starts unticked: a list filled from a week's shop
 * is mostly those, and sending them again would plan them twice.
 */
export function SendToPlan({ recipes, weeks }: { recipes: ListRecipe[]; weeks: SelectOption[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [week, setWeek] = useState(weeks[0].value)
  // Only what was changed by hand, so a recipe added meanwhile gets its default.
  const [ticked, setTicked] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const isTicked = (recipe: ListRecipe) => ticked[recipe.id] ?? recipe.plannedFor === null
  const chosen = recipes.filter(isTicked)

  async function send() {
    setBusy(true)
    setFailed(false)
    try {
      const response = await fetch(`/api/plan/weeks/${week}/recipes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipeIds: chosen.map((recipe) => recipe.id) }),
      })
      if (!response.ok) throw new Error()
      router.push(`/plan?from=${week}`)
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className={button({ variant: 'secondary', size: 'sm' })}
        onClick={() => setOpen(true)}
      >
        Send to Plan
      </button>
    )
  }

  return (
    <section aria-label="Send to Plan" className={cn(card, 'w-full space-y-4 p-5')}>
      <div className="space-y-1">
        <h2 className="text-[17px] font-semibold">Send to Plan</h2>
        <p className="text-[13px] text-(--color-ink-2)">
          Then drag them onto days and meals there. They stay on this list.
        </p>
      </div>
      <Select label="Week" options={weeks} value={week} onChange={setWeek} />
      <ul className="space-y-2">
        {recipes.map((recipe) => (
          <li key={recipe.id}>
            <label className="flex cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                className="size-4 shrink-0 cursor-pointer"
                checked={isTicked(recipe)}
                onChange={(event) => {
                  const next = event.target.checked
                  setTicked((current) => ({ ...current, [recipe.id]: next }))
                }}
              />
              <span>
                {recipe.title}
                {recipe.times !== 1 && ` ×${formatTimes(recipe.times)}`}
                {recipe.plannedFor !== null && (
                  <span className="text-[12px] text-(--color-ink-2)">
                    {' '}
                    Already planned, week of {recipe.plannedFor}
                  </span>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={button({ size: 'sm' })}
          disabled={busy || chosen.length === 0}
          onClick={() => void send()}
        >
          Send {chosen.length} {chosen.length === 1 ? 'recipe' : 'recipes'}
        </button>
        <button
          type="button"
          className={button({ variant: 'ghost', size: 'sm' })}
          disabled={busy}
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
      </div>
      {failed && (
        <p role="alert" className="text-[13px] text-(--color-alert)">
          Could not send those to Plan.
        </p>
      )}
    </section>
  )
}
