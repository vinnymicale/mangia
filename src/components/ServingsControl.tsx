'use client'

import { useState, useTransition } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Minus, Plus } from 'lucide-react'
import { MAX_TIMES, servingsQuery, type Scale } from '@/lib/scale'

/**
 * How many to make the recipe for. Kept in the address, so the amounts on the
 * page, the cook view and the printed card come from the same number.
 */
export function ServingsControl({ scale, unit }: { scale: Scale; unit: 'servings' | 'batches' }) {
  const router = useRouter()
  const pathname = usePathname()
  const { base } = scale
  // Leads the server, so a run of taps counts up without waiting for each one.
  const [wanted, setWanted] = useState(scale.wanted)
  const [seen, setSeen] = useState(scale.wanted)
  const [pending, startTransition] = useTransition()

  if (seen !== scale.wanted) {
    setSeen(scale.wanted)
    if (!pending) setWanted(scale.wanted)
  }

  function change(next: number) {
    setWanted(next)
    const query = servingsQuery({ base, wanted: next, factor: next / base })
    startTransition(() => router.replace(`${pathname}${query}`, { scroll: false }))
  }

  const step =
    'flex size-8 cursor-pointer items-center justify-center rounded-[6px] border border-(--color-border-hi) text-(--color-ink-2) transition-colors hover:border-(--color-ink) hover:text-(--color-ink) disabled:cursor-not-allowed disabled:opacity-40 print:hidden'

  return (
    <span role="group" aria-label={`How many ${unit}`} className="flex flex-wrap items-center gap-x-2.5">
      <button
        type="button"
        aria-label={`Fewer ${unit}`}
        disabled={wanted <= 1}
        onClick={() => change(wanted - 1)}
        className={step}
      >
        <Minus className="size-3.5" aria-hidden />
      </button>
      <span aria-live="polite">{wanted}</span>
      <button
        type="button"
        aria-label={`More ${unit}`}
        disabled={wanted >= base * MAX_TIMES}
        onClick={() => change(wanted + 1)}
        className={step}
      >
        <Plus className="size-3.5" aria-hidden />
      </button>
      {wanted !== base && (
        <button
          type="button"
          onClick={() => change(base)}
          className="cursor-pointer font-sans text-xs font-medium text-(--color-ink-2) underline underline-offset-2 hover:text-(--color-accent)"
        >
          Back to {base}
        </button>
      )}
    </span>
  )
}
