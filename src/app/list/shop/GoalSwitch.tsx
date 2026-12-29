'use client'

import { useOptimistic, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { cn } from '@/lib/utils'

/**
 * Whether macro goals lead the suggestions. Saved, so it stays put from week to
 * week, and generating a week goes by it too.
 */
export default function GoalSwitch({ on }: { on: boolean }) {
  const router = useRouter()
  const [shown, setShown] = useOptimistic(on)
  const [failed, setFailed] = useState(false)
  const [pending, startTransition] = useTransition()

  function toggle() {
    setFailed(false)
    startTransition(async () => {
      setShown(!on)
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ settings: { 'plan.suggestByGoals': on ? 'off' : 'on' } }),
      }).catch(() => null)
      if (response?.ok) router.refresh()
      else setFailed(true)
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <button
        type="button"
        role="switch"
        aria-checked={shown}
        disabled={pending}
        onClick={toggle}
        className="flex cursor-pointer items-center gap-2 text-[13px] font-medium disabled:cursor-default"
      >
        <span
          aria-hidden
          className={cn(
            'flex h-5 w-9 items-center rounded-full p-0.5 transition-colors',
            shown ? 'bg-(--color-accent)' : 'bg-(--color-border-hi)',
          )}
        >
          <span
            className={cn(
              'size-4 rounded-full bg-(--color-surface-hi) transition-transform',
              shown && 'translate-x-4',
            )}
          />
        </span>
        Match macro goals
      </button>
      {failed && (
        <span className="text-[13px] text-(--color-alert)" role="alert">
          Could not save that.
        </span>
      )}
    </div>
  )
}
