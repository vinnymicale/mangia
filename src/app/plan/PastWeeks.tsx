'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ChevronDown, Heart, History } from 'lucide-react'
import { button, card, field } from '@/components/ui'
import { Select, type SelectOption } from '@/components/Select'
import { cn } from '@/lib/utils'
import { monthDay, parseIsoDay } from '@/lib/plan/dates'
import type { PastWeek } from '@/lib/db/planHistory'

const PAGE = 10
const DEBOUNCE_MS = 200

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

function title(weekStart: string): string {
  const date = parseIsoDay(weekStart)!
  return `Week of ${monthDay(date)}, ${date.getUTCFullYear()}`
}

/** Earlier weeks, to look back at or to copy from. Loaded when opened. */
export default function PastWeeks({ targets }: { targets: SelectOption[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [favorites, setFavorites] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  const [version, setVersion] = useState(0)
  const [result, setResult] = useState<{ weeks: PastWeek[]; more: boolean } | null>(null)
  const [failed, setFailed] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query, limit: String(limit) })
        if (favorites) params.set('favorites', '1')
        const response = await fetch(`/api/plan/weeks?${params}`, { signal: controller.signal })
        if (!response.ok) throw new Error()
        setResult(await response.json())
        setFailed(false)
      } catch {
        // An answer to an older question is not a failure.
        if (!controller.signal.aborted) setFailed(true)
      }
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, query, favorites, limit, version])

  async function toggleFavorite(week: PastWeek) {
    const response = await fetch(`/api/plan/weeks/${week.weekStart}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ favorite: !week.favorite }),
    }).catch(() => null)
    setFailed(!response?.ok)
    setVersion((n) => n + 1)
    // The same week may be on the page below.
    router.refresh()
  }

  return (
    <section aria-label="Past weeks" className={cn(card, 'p-4')}>
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-2 text-left text-[15px] font-semibold text-(--color-ink)"
        onClick={() => setOpen((prior) => !prior)}
      >
        <History className="size-4 text-(--color-ink-2)" aria-hidden />
        Past weeks
        <span className="hidden text-[13px] font-normal text-(--color-ink-2) sm:inline">
          Look back, or copy a week&rsquo;s recipes
        </span>
        <ChevronDown
          className={cn('ml-auto size-4 text-(--color-ink-2) transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>

      {open && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              className={cn(field, 'max-w-sm flex-1 py-2 text-[14px]')}
              type="search"
              aria-label="Search past weeks"
              placeholder="Recipe or week name"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setLimit(PAGE)
              }}
            />
            <button
              type="button"
              aria-pressed={favorites}
              className={cn(
                button({ variant: 'secondary', size: 'sm' }),
                favorites && 'border-(--color-accent) bg-(--color-accent-soft) text-(--color-accent)',
              )}
              onClick={() => {
                setFavorites((prior) => !prior)
                setLimit(PAGE)
              }}
            >
              <Heart className={cn('size-3.5', favorites && 'fill-(--color-accent)')} aria-hidden />
              Favorites
            </button>
          </div>

          {failed && (
            <p className="text-[13px] text-(--color-alert)" role="alert">
              Could not load or save that. Try again.
            </p>
          )}
          {result === null && !failed && (
            <p className="text-[13px] text-(--color-ink-2)">Loading&hellip;</p>
          )}
          {result?.weeks.length === 0 && (
            <p className="text-[13px] text-(--color-ink-2)">
              {query.trim() !== ''
                ? 'No week matches that.'
                : favorites
                  ? 'No favorite weeks yet. Press the heart on a week to keep it here.'
                  : 'No earlier weeks have been planned yet.'}
            </p>
          )}

          <ul className="divide-y divide-(--color-border)">
            {result?.weeks.map((week) => {
              const isOpen = expanded === week.weekStart
              const heading = week.name ?? title(week.weekStart)
              return (
                <li key={week.weekStart} aria-label={heading} className="py-2.5">
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      aria-pressed={week.favorite}
                      aria-label={`Favorite ${heading}`}
                      className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-(--color-ink-2) hover:bg-(--color-accent-soft) hover:text-(--color-accent)"
                      onClick={() => void toggleFavorite(week)}
                    >
                      <Heart
                        className={cn(
                          'size-4',
                          week.favorite && 'fill-(--color-accent) text-(--color-accent)',
                        )}
                        aria-hidden
                      />
                    </button>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                      onClick={() => setExpanded(isOpen ? null : week.weekStart)}
                    >
                      <span className="text-[14px] font-semibold text-(--color-ink)">{heading}</span>
                      {week.name !== null && (
                        <span className="ml-2 text-[12px] text-(--color-ink-2)">
                          {title(week.weekStart)}
                        </span>
                      )}
                      {!isOpen && (
                        <span className="mt-0.5 block truncate text-[13px] text-(--color-ink-2)">
                          {week.entries.map((entry) => entry.name).join(', ')}
                        </span>
                      )}
                    </button>
                    <Link
                      href={`/plan?from=${week.weekStart}&weeks=1`}
                      className="shrink-0 pt-0.5 text-[13px] text-(--color-ink-2) underline underline-offset-2 hover:text-(--color-accent)"
                      aria-label={`Open ${heading}`}
                    >
                      Open
                    </Link>
                  </div>
                  {isOpen && <CopyForm week={week} targets={targets} />}
                </li>
              )
            })}
          </ul>

          {result?.more && (
            <button
              type="button"
              className={button({ variant: 'ghost', size: 'sm' })}
              onClick={() => setLimit((n) => n + PAGE)}
            >
              Show more weeks
            </button>
          )}
        </div>
      )}
    </section>
  )
}

/** Chooses what to bring along, and where to. Everything is ticked to start. */
function CopyForm({ week, targets }: { week: PastWeek; targets: SelectOption[] }) {
  const router = useRouter()
  const options = targets.filter((target) => target.value !== week.weekStart)
  const [to, setTo] = useState(options[0].value)
  const [days, setDays] = useState(false)
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set())
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null)
  const [pending, startTransition] = useTransition()

  const offered = week.entries.filter((entry) => days || !entry.quick)
  const itemIds = offered.map((entry) => entry.itemId).filter((id) => !skipped.has(id))

  function copy() {
    startTransition(async () => {
      const response = await fetch(`/api/plan/weeks/${week.weekStart}/copy`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to, itemIds, days }),
      }).catch(() => null)
      if (!response?.ok) {
        setMessage({ text: 'Could not copy that.', failed: true })
        return
      }
      const { recipes, meals } = (await response.json()) as { recipes: number; meals: number }
      const added = [
        ...(recipes > 0 ? [plural(recipes, 'recipe')] : []),
        ...(meals > 0 ? [plural(meals, 'meal')] : []),
      ]
      setMessage({
        text: added.length > 0 ? `Copied ${added.join(' and ')}.` : 'That week already has all of these.',
        failed: false,
      })
      router.refresh()
    })
  }

  return (
    <div className="mt-2 space-y-3 pl-9">
      <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {offered.map((entry) => (
          <li key={entry.itemId}>
            <label className="flex cursor-pointer items-baseline gap-2 text-[14px] text-(--color-ink)">
              <input
                type="checkbox"
                className="accent-(--color-accent)"
                checked={!skipped.has(entry.itemId)}
                onChange={() =>
                  setSkipped((prior) => {
                    const next = new Set(prior)
                    if (!next.delete(entry.itemId)) next.add(entry.itemId)
                    return next
                  })
                }
              />
              <span className="min-w-0 break-words">{entry.name}</span>
              {entry.meals > 0 && (
                <span className="shrink-0 text-[12px] text-(--color-ink-2)">
                  {plural(entry.meals, 'meal')}
                </span>
              )}
            </label>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-3">
        <fieldset className="flex gap-3 text-[13px] text-(--color-ink)">
          <legend className="sr-only">What to copy</legend>
          {[false, true].map((value) => (
            <label key={String(value)} className="flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                className="accent-(--color-accent)"
                name={`copy-${week.weekStart}`}
                checked={days === value}
                onChange={() => setDays(value)}
              />
              {value ? 'Recipes and days' : 'Recipes only'}
            </label>
          ))}
        </fieldset>
        <Select label="To" name="Copy to" options={options} value={to} onChange={setTo} />
        <button
          type="button"
          className={button({ size: 'sm' })}
          disabled={pending || itemIds.length === 0}
          onClick={copy}
        >
          {pending ? 'Copying…' : 'Copy'}
        </button>
        {message !== null && (
          <span
            role={message.failed ? 'alert' : 'status'}
            className={cn('text-[13px]', message.failed ? 'text-(--color-alert)' : 'text-(--color-ink-2)')}
          >
            {message.text}
          </span>
        )}
      </div>
    </div>
  )
}
