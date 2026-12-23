'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Plus } from 'lucide-react'
import { button } from '@/components/ui'
import { cn } from '@/lib/utils'

/** Puts one thing from the flyer on the shopping list. */
export default function AddItem({ name, onList }: { name: string; onList: boolean }) {
  const router = useRouter()
  const [listed, setListed] = useState(onList)
  const [seen, setSeen] = useState(onList)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [, startTransition] = useTransition()

  // The server's word wins whenever it changes, such as after a recipe that
  // uses this is added.
  if (seen !== onList) {
    setSeen(onList)
    setListed(onList)
  }

  async function add() {
    if (listed || busy) return
    setBusy(true)
    setFailed(false)
    try {
      const response = await fetch('/api/list/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      if (!response.ok) throw new Error()
      setListed(true)
      startTransition(() => router.refresh())
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const Icon = listed ? Check : Plus
  // Stays a button once added, so the keyboard focus is not lost.
  return (
    <button
      type="button"
      aria-label={listed ? `${name} is on the shopping list` : `Add ${name} to the shopping list`}
      aria-disabled={listed || busy}
      onClick={() => void add()}
      className={cn(
        button({ variant: 'ghost', size: 'sm' }),
        'shrink-0 gap-1.5 px-2.5 text-xs whitespace-nowrap text-(--color-accent)',
        listed && 'cursor-default hover:bg-transparent hover:text-(--color-accent)',
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      <span aria-live="polite">{failed ? 'Try again' : listed ? 'On the list' : 'Add to list'}</span>
    </button>
  )
}
