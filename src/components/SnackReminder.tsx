'use client'

import { useId, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, Plus, Printer, X } from 'lucide-react'
import { button, card, field } from '@/components/ui'
import { cn } from '@/lib/utils'

export interface SnackOption {
  id: string
  name: string
  /** What it brings, in a line. */
  facts: string
  /** What is on sale for it, or null. */
  sale: string | null
}

/**
 * The way to the page to print. Asks about snacks first, because by then the
 * meals are settled and snacks are what gets forgotten.
 */
export default function SnackReminder({
  href,
  snacks,
  options,
}: {
  href: string
  /** Snacks on the list already. */
  snacks: string[]
  /** Quick adds to snack on, those on sale first. */
  options: SnackOption[]
}) {
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const [query, setQuery] = useState('')
  const [added, setAdded] = useState<string[]>([])
  const [failed, setFailed] = useState(false)
  const [busy, startTransition] = useTransition()

  const words = query.trim().toLowerCase().split(/\s+/)
  const found = options.filter((option) => words.every((word) => option.name.toLowerCase().includes(word)))
  const typed = query.trim()

  function add(body: { quickAddId: string } | { name: string }, name: string) {
    setFailed(false)
    startTransition(async () => {
      const response = await fetch('/api/list/snacks', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => null)
      if (!response?.ok) {
        setFailed(true)
        return
      }
      setAdded((prior) => [...prior, name])
      setQuery('')
      router.refresh()
    })
  }

  return (
    <>
      <button
        type="button"
        className={button({ variant: 'secondary', size: 'sm' })}
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        <Printer className="size-3.5" aria-hidden />
        Export
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={headingId}
        // A click on the dialog itself, not its content, is on the backdrop.
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close()
        }}
        className={cn(
          card,
          'm-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg p-0 text-(--color-ink)',
          'backdrop:bg-(--color-ink)/40',
        )}
      >
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
          <div className="flex items-start gap-3 pt-5 pr-4 pb-3 pl-6">
            <div className="min-w-0 flex-1">
              <h2 id={headingId} className="text-xl font-bold">
                Any snacks to add?
              </h2>
              <p className="mt-1 text-[13px] text-(--color-ink-2)">
                {snacks.length === 0
                  ? 'There are none on the list yet.'
                  : `On the list: ${snacks.join(', ')}.`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label="Close"
              className={cn(button({ variant: 'ghost', size: 'sm' }), 'px-2')}
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>

          <form
            className="flex gap-2 px-6 pb-3"
            onSubmit={(event) => {
              event.preventDefault()
              if (typed !== '') add({ name: typed }, typed)
            }}
          >
            <input
              type="search"
              autoComplete="off"
              maxLength={120}
              className={cn(field, 'min-w-0 flex-1 py-1.5')}
              aria-label="Find or type a snack"
              placeholder="Find a snack, or type your own"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {typed !== '' && (
              <button className={button({ variant: 'secondary', size: 'sm' })} disabled={busy}>
                Add as typed
              </button>
            )}
          </form>

          {failed && (
            <p className="px-6 pb-3 text-[13px] text-(--color-alert)" role="alert">
              Could not add that snack.
            </p>
          )}

          {found.length > 0 && (
            <ul
              aria-label="Snacks"
              className="min-h-24 divide-y divide-(--color-border) overflow-y-auto border-y border-(--color-border)"
            >
              {found.map((option) => (
                <li key={option.id} className="flex items-center gap-3 py-2 pr-4 pl-6">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{option.name}</p>
                    <p className="tnum text-[12px] text-(--color-ink-2)">{option.facts}</p>
                    {option.sale !== null && (
                      <p className="text-[12px] font-semibold text-(--color-accent)">On sale: {option.sale}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    className={button({ variant: 'secondary', size: 'sm' })}
                    aria-label={`Add ${option.name}`}
                    disabled={busy}
                    onClick={() => add({ quickAddId: option.id }, option.name)}
                  >
                    {added.includes(option.name) ? (
                      <Check className="size-3.5" aria-hidden />
                    ) : (
                      <Plus className="size-3.5" aria-hidden />
                    )}
                    {added.includes(option.name) ? 'Added' : 'Add'}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex justify-end p-4">
            <Link href={href} className={button({})}>
              {snacks.length + added.length === 0 ? 'Export without snacks' : 'Continue to export'}
            </Link>
          </div>
        </div>
      </dialog>
    </>
  )
}
