'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { button } from '@/components/ui'

/** Brings a week's list back in line with the week's recipes. */
export default function UpdateList({ week }: { week: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  async function update() {
    setBusy(true)
    setMessage(null)
    try {
      const response = await fetch(`/api/plan/weeks/${week}/list`, { method: 'POST' })
      if (!response.ok) throw new Error()
      startTransition(() => router.refresh())
    } catch {
      setMessage('Could not update the list.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {message && (
        <span className="text-[13px] text-(--color-alert)" role="alert">
          {message}
        </span>
      )}
      <Link className={button({ variant: 'ghost', size: 'sm' })} href={`/plan/shop?week=${week}`}>
        Change recipes
      </Link>
      <button
        type="button"
        className={button({ variant: 'secondary', size: 'sm' })}
        disabled={busy || pending}
        onClick={() => void update()}
      >
        {busy || pending ? 'Updating…' : 'Update list'}
      </button>
    </div>
  )
}
