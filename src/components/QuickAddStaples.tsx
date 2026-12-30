'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { button, field } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { QuickAdd } from '@/lib/db/quickAdds'
import { formatMacros } from '@/lib/plan/macros'

/**
 * The quick adds, and which of them are always in the house. Foods eaten as they
 * are, apart from what recipes are cooked with.
 */
export function QuickAddStaples({
  quickAdds,
  ideas,
}: {
  quickAdds: QuickAdd[]
  /** How many ready-made snacks are not here yet. */
  ideas: number
}) {
  const router = useRouter()
  const [query, setQuery] = useState('')
  // Boxes just ticked, ahead of the server.
  const [ticked, setTicked] = useState<Record<string, boolean>>({})
  const [failed, setFailed] = useState(false)
  const [busy, startTransition] = useTransition()

  const words = query.trim().toLowerCase().split(/\s+/)
  const found = quickAdds
    .filter((quickAdd) => words.every((word) => quickAdd.name.toLowerCase().includes(word)))
    // By what the server says, so a row does not jump from under the finger.
    .sort((a, b) => Number(b.staple) - Number(a.staple) || a.name.localeCompare(b.name))
  const count = quickAdds.filter(({ id, staple }) => ticked[id] ?? staple).length

  async function send(url: string, init: RequestInit): Promise<boolean> {
    setFailed(false)
    const response = await fetch(url, init).catch(() => null)
    if (!response?.ok) {
      setFailed(true)
      return false
    }
    startTransition(() => router.refresh())
    return true
  }

  async function toggle({ id, ...quickAdd }: QuickAdd, staple: boolean) {
    setTicked((prior) => ({ ...prior, [id]: staple }))
    const saved = await send(`/api/plan/quick-adds/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...quickAdd, staple }),
    })
    if (!saved) setTicked((prior) => ({ ...prior, [id]: !staple }))
  }

  return (
    <section aria-labelledby="quick-add-staples" className="space-y-4">
      <div>
        <h2 id="quick-add-staples" className="text-[17px] font-semibold">
          Quick adds
        </h2>
        <p className="mt-1 text-[13px] text-(--color-ink-2)">
          Foods and snacks you eat as they are. Tick the ones you always have, and a planned week
          leaves them off the shopping list. Change them on the{' '}
          <Link href="/plan" className="underline underline-offset-2">
            Plan page
          </Link>
          .
        </p>
      </div>

      {ideas > 0 && (
        <button
          type="button"
          className={button({ variant: 'secondary', size: 'sm' })}
          disabled={busy}
          onClick={() => void send('/api/plan/quick-adds/snacks', { method: 'POST' })}
        >
          Add {ideas} gluten-free, dairy-free snacks
        </button>
      )}

      {failed && (
        <p role="alert" className="text-[13px] text-(--color-alert)">
          Could not save that.
        </p>
      )}

      {quickAdds.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <input
              type="search"
              aria-label="Filter quick adds"
              placeholder="Filter quick adds"
              className={cn(field, 'max-w-xs')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <p className="tnum text-[13px] text-(--color-ink-2)">
              {count} of {quickAdds.length} always in the house
            </p>
          </div>
          {found.length === 0 ? (
            <p className="text-sm text-(--color-ink-2)">No quick add by that name.</p>
          ) : (
            <ul
              aria-label="Quick adds"
              className="max-h-[28rem] divide-y divide-(--color-border) overflow-y-auto border-y border-(--color-border)"
            >
              {found.map((quickAdd) => (
                <li key={quickAdd.id}>
                  <label className="flex cursor-pointer items-center gap-3 py-2 pr-2">
                    <input
                      type="checkbox"
                      className="size-4 shrink-0"
                      checked={ticked[quickAdd.id] ?? quickAdd.staple}
                      aria-label={`Always have ${quickAdd.name}`}
                      onChange={(event) => void toggle(quickAdd, event.target.checked)}
                    />
                    <span className="min-w-0 text-sm">
                      {quickAdd.name}
                      <span className="tnum block text-[12px] text-(--color-ink-2)">
                        {formatMacros(quickAdd) || 'No macros entered'}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
