'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Minus, Plus } from 'lucide-react'
import { MAX_RECIPES_PER_WEEK } from '@/lib/config-shared'

/** How long to sit on a flurry of clicks before sending the last one. */
const DEBOUNCE_MS = 300

const step =
  'cursor-pointer rounded-[7px] border border-(--color-border-hi) p-2.5 text-(--color-ink) transition-colors hover:border-(--color-ink) disabled:cursor-not-allowed disabled:opacity-40'

export default function TargetStepper({ week, target }: { week: string; target: number }) {
  const router = useRouter()
  const [value, setValue] = useState(target)
  const [failed, setFailed] = useState(false)
  const [, startTransition] = useTransition()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    [],
  )

  function change(next: number) {
    setValue(next)
    setFailed(false)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      void fetch(`/api/plan/weeks/${week}/target`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipes: next }),
      }).then(
        (response) => {
          if (response.ok) startTransition(() => router.refresh())
          else setFailed(true)
        },
        () => setFailed(true),
      )
    }, DEBOUNCE_MS)
  }

  return (
    <div>
      <div className="flex items-center gap-3" role="group" aria-label="Recipes this week">
        <button
          type="button"
          className={step}
          aria-label="One fewer recipe"
          disabled={value <= 1}
          onClick={() => change(value - 1)}
        >
          <Minus size={16} aria-hidden />
        </button>
        <output className="tnum min-w-8 text-center text-2xl font-bold">{value}</output>
        <button
          type="button"
          className={step}
          aria-label="One more recipe"
          disabled={value >= MAX_RECIPES_PER_WEEK}
          onClick={() => change(value + 1)}
        >
          <Plus size={16} aria-hidden />
        </button>
      </div>
      {failed && (
        <p className="mt-2 text-[13px] text-(--color-alert)" role="alert">
          Could not save that count.
        </p>
      )}
    </div>
  )
}
