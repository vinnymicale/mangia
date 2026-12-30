'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { X } from 'lucide-react'
import { button } from '@/components/ui'
import { cn } from '@/lib/utils'

/**
 * Not DeleteButton: that one demands a `redirectTo` and always navigates, and
 * its arm-then-confirm costs two taps — wrong on a board with 42 slots where
 * unassigning is cheap to undo. One tap, no confirmation, for now.
 */
export default function RemoveButton({
  endpoint,
  name,
  compact = false,
}: {
  endpoint: string
  name: string
  /** For a row with no height to spare. */
  compact?: boolean
}) {
  const router = useRouter()
  const [failed, setFailed] = useState(false)
  const [pending, startTransition] = useTransition()

  async function remove() {
    setFailed(false)
    const response = await fetch(endpoint, { method: 'DELETE' })
    if (!response.ok) {
      setFailed(true)
      return
    }
    startTransition(() => router.refresh())
  }

  return (
    <>
      <button
        className={cn(button({ variant: 'ghost', size: 'sm' }), compact && 'px-1.5 py-1')}
        type="button"
        aria-label={`Remove ${name}`}
        disabled={pending}
        onClick={() => void remove()}
      >
        <X aria-hidden="true" className="size-3.5" />
      </button>
      {failed && (
        <span className="text-[12px] text-(--color-alert)" role="alert">
          Could not remove that.
        </span>
      )}
    </>
  )
}
