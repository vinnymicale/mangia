'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { cn } from '@/lib/utils'
import { QUIET } from './quiet'

/** Quarters of a serving, up to four. */
const CHOICES = Array.from({ length: 16 }, (_, i) => (i + 1) / 4)

/**
 * How many servings one person has of something. Always in view when it is not
 * one, since that is worth knowing when dishing up.
 */
export default function Portion({ id, name, servings }: { id: string; name: string; servings: number }) {
  const router = useRouter()
  const [value, setValue] = useState(servings)
  const [failed, setFailed] = useState(false)
  const [, startTransition] = useTransition()

  async function save(next: number) {
    setValue(next)
    setFailed(false)
    const response = await fetch(`/api/plan/slots/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ servings: next }),
    }).catch(() => null)
    if (!response?.ok) {
      setValue(servings)
      setFailed(true)
      return
    }
    startTransition(() => router.refresh())
  }

  return (
    <>
      <select
        aria-label={`Servings of ${name}`}
        title="Servings"
        className={cn(
          'tnum cursor-pointer appearance-none rounded-[5px] px-1.5 py-0.5 text-center text-[12px]',
          value === 1
            ? cn('bg-transparent text-(--color-ink-2) hover:text-(--color-ink)', QUIET)
            : 'bg-(--color-accent-soft) font-semibold text-(--color-accent)',
        )}
        value={value}
        onChange={(event) => void save(Number(event.target.value))}
      >
        {CHOICES.map((choice) => (
          <option key={choice} value={choice}>
            ×{choice}
          </option>
        ))}
      </select>
      {failed && (
        <span className="text-[12px] text-(--color-alert)" role="alert">
          Could not save that.
        </span>
      )}
    </>
  )
}
