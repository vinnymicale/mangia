'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { button, field, label } from '@/components/ui'

interface Preview {
  route: string
  counts: Record<string, number>
  items: { name: string; quantity: number; kind: string }[]
}

/**
 * The paste box. Mangia is served over plain http on the LAN, where the
 * clipboard API is unavailable, so nothing here may read the clipboard: the
 * bookmarklet copies on hungryroot.com (https) and the cook pastes by hand.
 */
export default function ImportBox({ weekStart }: { weekStart: string }) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  async function send(commit: boolean) {
    setError(null)
    let payload: unknown
    try {
      payload = JSON.parse(text)
    } catch {
      setError('That is not JSON.')
      return
    }
    const response = await fetch('/api/plan/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ weekStart, payload, commit }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      setError(body?.error ?? 'Could not import that.')
      return
    }
    if (!commit) {
      setPreview((await response.json()) as Preview)
      return
    }
    setText('')
    setPreview(null)
    startTransition(() => router.refresh())
  }

  return (
    <div className="space-y-3">
      <label className={label} htmlFor={`paste-${weekStart}`}>
        Paste Hungryroot export
      </label>
      <textarea
        className={field}
        id={`paste-${weekStart}`}
        rows={3}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="flex items-center gap-3">
        <button
          className={button({ variant: 'secondary', size: 'sm' })}
          type="button"
          disabled={text.trim() === '' || pending}
          onClick={() => void send(false)}
        >
          Preview
        </button>
        <button
          className={button({ size: 'sm' })}
          type="button"
          disabled={preview === null || pending}
          onClick={() => void send(true)}
        >
          Add to this week
        </button>
        {preview && (
          <p className="text-[13px] text-(--color-ink-2)">
            {preview.items.length} items from the {preview.route} route:{' '}
            {preview.counts.recipe ?? 0} recipes, {preview.counts.meal ?? 0} meals,{' '}
            {preview.counts.grocery ?? 0} groceries.
          </p>
        )}
      </div>
      {error && (
        <p className="text-[13px] text-(--color-alert)" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
