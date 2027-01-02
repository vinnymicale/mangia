'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { MapPin } from 'lucide-react'
import { button, card, field, label } from '@/components/ui'
import { STORES, STORE_IDS, formatLocation, type Branch, type ChosenStore } from '@/lib/flyer/stores'
import { cn } from '@/lib/utils'
import Dialog from './Dialog'

/** Saves a choice. Answers with what went wrong, or null. */
async function choose(body: { store: string } | { branch: string } | { zip: string }) {
  try {
    const response = await fetch('/api/flyers/store', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (response.ok) return null
    return ((await response.json().catch(() => null))?.error as string) ?? 'Could not save that.'
  } catch {
    return 'Could not save that.'
  }
}

/**
 * Which store the prices are from, and which branch of it. Saved for the whole
 * household, so suggestions, generated weeks and the list all follow it.
 */
export default function StoreBar({ store }: { store: ChosenStore }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [pending, startTransition] = useTransition()

  async function pick(id: string) {
    if (id === store.id) return
    setSaving(true)
    setError(await choose({ store: id }))
    setSaving(false)
    startTransition(() => router.refresh())
  }

  return (
    <section
      aria-label="Store"
      className={cn(card, 'mb-6 flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4')}
    >
      <fieldset className="flex items-center gap-3" disabled={saving || pending}>
        <legend className="sr-only">Prices from</legend>
        <span className="text-[13px] text-(--color-ink-2) max-sm:hidden" aria-hidden>
          Prices from
        </span>
        <div className="flex rounded-[7px] border border-(--color-border-hi) p-0.5">
          {STORE_IDS.map((id) => (
            <label
              key={id}
              className={cn(
                'cursor-pointer rounded-[5px] px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap',
                'has-focus-visible:ring-2 has-focus-visible:ring-(--color-accent)',
                id === store.id
                  ? 'bg-(--color-accent) text-(--color-accent-ink)'
                  : 'text-(--color-ink-2) hover:text-(--color-ink)',
              )}
            >
              <input
                type="radio"
                name="store"
                className="sr-only"
                checked={id === store.id}
                onChange={() => void pick(id)}
              />
              {STORES[id].name}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex min-w-0 flex-1 basis-64 flex-wrap items-center gap-x-2 gap-y-1">
        {STORES[store.id].hasLocations ? (
          <>
            <p
              className={cn(
                'flex items-center gap-2 text-[15px] font-semibold',
                !store.ready && 'text-(--color-alert)',
              )}
            >
              <MapPin className={cn('size-5 shrink-0', store.ready && 'text-(--color-accent)')} aria-hidden />
              <span>{store.location ? formatLocation(store.location) : 'No location chosen'}</span>
            </p>
            <Dialog
              trigger={store.location ? 'Change location' : 'Choose location'}
              triggerLabel={store.location ? 'Change location' : 'Choose location'}
              title={`Which ${store.name}?`}
            >
              {(close) => <LocationPicker onDone={close} />}
            </Dialog>
          </>
        ) : (
          <p className="text-[13px] text-(--color-ink-2)">
            {store.name}’s flyer is not listed by location.
          </p>
        )}
      </div>

      {error && (
        <p className="w-full text-[13px] text-(--color-alert)" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

/** As many as fit without becoming a list to read through. */
const SHOWN = 30

function LocationPicker({ onDone }: { onDone: () => void }) {
  const router = useRouter()
  const [branches, setBranches] = useState<Branch[] | null>(null)
  const [query, setQuery] = useState('')
  const [zip, setZip] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Asked for on the first key, not on opening the page: it is the store's site.
  async function search(text: string) {
    setQuery(text)
    if (branches !== null || busy) return
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/flyers/store')
      const answer = await response.json().catch(() => null)
      if (!response.ok) throw new Error(answer?.error)
      setBranches(answer.branches)
    } catch (cause) {
      setError(
        `${(cause instanceof Error && cause.message) || 'The list of stores could not be loaded.'} You can use a ZIP code instead.`,
      )
    } finally {
      setBusy(false)
    }
  }

  async function save(body: { branch: string } | { zip: string }) {
    setBusy(true)
    const failure = await choose(body)
    setBusy(false)
    setError(failure)
    if (failure !== null) return
    router.refresh()
    onDone()
  }

  const words = query.toLowerCase().split(/[\s,]+/).filter(Boolean)
  const found =
    words.length === 0
      ? []
      : (branches ?? []).filter((branch) => {
          const text = branch.label.toLowerCase()
          return words.every((word) => text.includes(word))
        })

  return (
    <div className="space-y-5 px-6 pb-6">
      <div className="space-y-2">
        <label className={label} htmlFor="store-search">
          Town or street
        </label>
        <input
          id="store-search"
          type="search"
          className={field}
          autoComplete="off"
          placeholder="Quincy"
          value={query}
          onChange={(event) => void search(event.target.value)}
        />
        {branches === null && busy && (
          <p className="text-[13px] text-(--color-ink-2)" role="status">
            Loading the stores…
          </p>
        )}
        {branches !== null && words.length > 0 && found.length === 0 && (
          <p className="text-[13px] text-(--color-ink-2)">No store matches that.</p>
        )}
        {found.length > 0 && (
          <ul
            aria-label="Stores"
            className="max-h-72 divide-y divide-(--color-border) overflow-y-auto rounded-[7px] border border-(--color-border)"
          >
            {found.slice(0, SHOWN).map((branch) => (
              <li key={branch.path}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void save({ branch: branch.path })}
                  className="w-full cursor-pointer px-4 py-2.5 text-left text-sm hover:bg-(--color-accent-soft) disabled:cursor-default"
                >
                  {branch.label}
                </button>
              </li>
            ))}
          </ul>
        )}
        {found.length > SHOWN && (
          <p className="text-[13px] text-(--color-ink-2)">
            {found.length - SHOWN} more. Type more to narrow it down.
          </p>
        )}
      </div>

      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault()
          void save({ zip })
        }}
      >
        <label className={label} htmlFor="store-zip">
          Or just a ZIP code
        </label>
        <div className="flex gap-2.5">
          <input
            id="store-zip"
            className={cn(field, 'max-w-32')}
            inputMode="numeric"
            maxLength={5}
            value={zip}
            onChange={(event) => setZip(event.target.value.replace(/\D/g, ''))}
          />
          <button
            type="submit"
            className={button({ variant: 'secondary', size: 'sm' })}
            disabled={busy || zip.length !== 5}
          >
            Use ZIP code
          </button>
        </div>
      </form>

      {error && (
        <p className="text-[13px] text-(--color-alert)" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
