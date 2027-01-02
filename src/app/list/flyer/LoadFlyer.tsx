'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { button, field, label } from '@/components/ui'
import type { FlyerLoadResult } from '@/lib/flyer/flyer-shared'

/**
 * Loads the current flyer. The paste box only appears once a download has
 * failed: it is a way round the store refusing the server, not a second way
 * in. Without an address to copy from, there is none. Like the Hungryroot box, it cannot read the clipboard over plain http.
 */
export default function LoadFlyer({ url }: { url: string | null }) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pending, startTransition] = useTransition()

  async function load(body: { payload?: unknown }) {
    setError(null)
    setStatus(null)
    setBusy(true)
    try {
      const response = await fetch('/api/flyers/refresh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(result?.error)
      const { items, skipped } = result as FlyerLoadResult
      setStatus(
        `Loaded ${items} products.` +
          (skipped > 0 ? ` ${skipped} could not be read and were left out.` : ''),
      )
      setText('')
      setFailed(false)
      startTransition(() => router.refresh())
    } catch (cause) {
      setError((cause instanceof Error && cause.message) || 'The flyer could not be loaded.')
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  function loadPasted() {
    let payload: unknown
    try {
      payload = JSON.parse(text)
    } catch {
      setError('That is not JSON. Copy everything on the page, from the first { to the last }.')
      return
    }
    void load({ payload })
  }

  return (
    <div className="space-y-3">
      <button
        className={button({ size: 'sm' })}
        type="button"
        disabled={busy || pending}
        onClick={() => void load({})}
      >
        {busy ? 'Loading…' : 'Load this week’s flyer'}
      </button>
      {status && (
        <p className="text-[13px] text-(--color-ink-2)" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="text-[13px] text-(--color-alert)" role="alert">
          {error}
        </p>
      )}
      {failed && url !== null && (
        <div className="max-w-2xl space-y-2">
          <p className="text-[13px] text-(--color-ink-2)">
            Your browser may still be able to open it. Go to{' '}
            <a className="break-all underline underline-offset-2" href={url} target="_blank" rel="noreferrer">
              the flyer data
            </a>
            , select everything, copy it, and paste it here.
          </p>
          <label className={label} htmlFor="paste-flyer">
            Paste the flyer data
          </label>
          <textarea
            className={field}
            id="paste-flyer"
            rows={4}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <button
            className={button({ variant: 'secondary', size: 'sm' })}
            type="button"
            disabled={text.trim() === '' || busy || pending}
            onClick={loadPasted}
          >
            Use pasted flyer
          </button>
        </div>
      )}
    </div>
  )
}
