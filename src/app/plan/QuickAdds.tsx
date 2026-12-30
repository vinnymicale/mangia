'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil, Plus, X } from 'lucide-react'
import { button, field, label } from '@/components/ui'
import { DeleteButton } from '@/components/DeleteButton'
import { cn } from '@/lib/utils'
import { formatMacros, macroFieldLabel, MACRO_KEYS, type MacroKey } from '@/lib/plan/macros'
import type { QuickAdd } from '@/lib/db/quickAdds'
import { MEALS, type Meal } from './window'

/**
 * Things eaten often that need no recipe. The same list in every week, and
 * nothing here is ever used up. It only opens while something is being looked
 * for, so that a long one does not push the week's own list off the screen.
 */
export default function QuickAdds({
  quickAdds,
  weekStart,
  selected,
  returnTo,
  onTap,
  onDragStart,
  onDragEnd,
}: {
  quickAdds: QuickAdd[]
  weekStart: string
  /** The one waiting for a slot. */
  selected: string | null
  /** This page, to come back to after deleting one. */
  returnTo: string
  onTap: (id: string) => void
  onDragStart: (id: string) => void
  onDragEnd: () => void
}) {
  // An id, or 'new'.
  const [editing, setEditing] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  // A press, not a blur: tapping a row takes the focus off the box first.
  useEffect(() => {
    if (!open) return
    function onPress(event: PointerEvent) {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPress)
    return () => document.removeEventListener('pointerdown', onPress)
  }, [open])

  const words = query.trim().toLowerCase().split(/\s+/)
  const found = quickAdds.filter((quickAdd) =>
    words.every((word) => quickAdd.name.toLowerCase().includes(word)),
  )
  const edited = quickAdds.find((quickAdd) => quickAdd.id === editing)
  const held = quickAdds.find((quickAdd) => quickAdd.id === selected)

  function pick(id: string) {
    onTap(id)
    setOpen(false)
    setQuery('')
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-(--color-ink)">Quick adds</h3>
        <button
          type="button"
          className={cn(button({ variant: 'ghost', size: 'sm' }), 'px-2 py-1')}
          aria-expanded={editing === 'new'}
          onClick={() => setEditing((prior) => (prior === 'new' ? null : 'new'))}
        >
          <Plus className="size-3.5" aria-hidden />
          New quick add
        </button>
      </div>

      {editing === 'new' && (
        <QuickAddForm idPrefix={`${weekStart}-new`} onDone={() => setEditing(null)} />
      )}
      {edited && (
        <QuickAddForm
          key={edited.id}
          idPrefix={`${weekStart}-${edited.id}`}
          quickAdd={edited}
          returnTo={returnTo}
          onDone={() => setEditing(null)}
        />
      )}

      {quickAdds.length === 0 && editing === null && (
        <p className="text-[13px] text-(--color-ink-2)">
          For things without a recipe, like a protein shake. They stay here every week.
        </p>
      )}

      {held && (
        <p className="mt-1 mb-2 flex items-center gap-2 rounded-[7px] bg-(--color-accent-soft)/50 px-2.5 py-1.5 text-[13px] text-(--color-accent)">
          <span className="min-w-0 flex-1">
            <span className="font-semibold">{held.name}</span>: tap the meals it is for
          </span>
          <button
            type="button"
            className="shrink-0 cursor-pointer"
            aria-label={`Put ${held.name} down`}
            onClick={() => onTap(held.id)}
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </p>
      )}

      {quickAdds.length > 0 && (
        <div
          ref={box}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !open) return
            // Only closes this, and leaves what is picked up alone.
            event.stopPropagation()
            setOpen(false)
          }}
          onBlur={(event) => {
            // Tabbing on. A press elsewhere has no next element, and is seen above.
            if (event.relatedTarget !== null && !event.currentTarget.contains(event.relatedTarget)) {
              setOpen(false)
            }
          }}
        >
          <input
            className={cn(field, 'px-2.5 py-1.5 text-[14px]')}
            type="search"
            autoComplete="off"
            aria-label="Search quick adds"
            placeholder={`Search ${quickAdds.length} quick ${quickAdds.length === 1 ? 'add' : 'adds'}`}
            value={query}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={(event) => {
              setQuery(event.target.value)
              setOpen(true)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && query.trim() !== '' && found.length > 0) pick(found[0].id)
            }}
          />
          {open && found.length === 0 && (
            <p className="mt-2 text-[13px] text-(--color-ink-2)" role="status">
              No quick add by that name.
            </p>
          )}
          {open && found.length > 0 && (
            <ul
              aria-label="Quick adds"
              className="mt-1 max-h-60 divide-y divide-(--color-border) overflow-y-auto rounded-[9px] border border-(--color-border) px-2.5"
            >
              {found.map((quickAdd) => (
                <li
                  key={quickAdd.id}
                  className="flex cursor-grab items-center gap-2 py-1.5 text-[14px] hover:bg-(--color-surface-hi) active:cursor-grabbing"
                  draggable
                  onDragStart={() => onDragStart(quickAdd.id)}
                  onDragEnd={() => {
                    onDragEnd()
                    setOpen(false)
                  }}
                >
                  <button
                    type="button"
                    className={cn(
                      'min-w-0 flex-1 cursor-pointer text-left text-(--color-ink) transition-colors hover:text-(--color-accent)',
                      selected === quickAdd.id && 'font-semibold text-(--color-accent)',
                    )}
                    aria-label={`Select ${quickAdd.name}`}
                    onClick={() => pick(quickAdd.id)}
                  >
                    {quickAdd.name}
                    <span className="block text-[12px] font-normal text-(--color-ink-2)">
                      {formatMacros(quickAdd) || 'No macros entered'}
                      {quickAdd.staple && ' · staple'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className={cn(button({ variant: 'ghost', size: 'sm' }), 'shrink-0')}
                    aria-label={`Edit ${quickAdd.name}`}
                    onClick={() => {
                      setEditing(quickAdd.id)
                      setOpen(false)
                    }}
                  >
                    <Pencil className="size-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

function QuickAddForm({
  idPrefix,
  quickAdd,
  returnTo = '/plan',
  onDone,
}: {
  idPrefix: string
  quickAdd?: QuickAdd
  returnTo?: string
  onDone: () => void
}) {
  const router = useRouter()
  const [name, setName] = useState(quickAdd?.name ?? '')
  const [amounts, setAmounts] = useState(
    () =>
      Object.fromEntries(
        MACRO_KEYS.map((key) => [key, quickAdd?.[key] == null ? '' : String(quickAdd[key])]),
      ) as Record<MacroKey, string>,
  )
  const [buy, setBuy] = useState(quickAdd?.buy ?? '')
  const [staple, setStaple] = useState(quickAdd?.staple ?? false)
  const [autoMeals, setAutoMeals] = useState<Meal[]>(quickAdd?.autoMeals ?? ['lunch', 'dinner'])
  const [failed, setFailed] = useState(false)
  const [pending, startTransition] = useTransition()

  function save() {
    startTransition(async () => {
      const macros = Object.fromEntries(
        // Blank is "not known", which is not zero.
        MACRO_KEYS.map((key) => [key, amounts[key].trim() === '' ? null : Number(amounts[key])]),
      )
      const response = await fetch(`/api/plan/quick-adds${quickAdd ? `/${quickAdd.id}` : ''}`, {
        method: quickAdd ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, ...macros, staple, buy, autoMeals }),
      }).catch(() => null)
      if (!response?.ok) {
        setFailed(true)
        return
      }
      // Closes once the new values are here. Opened again before that, it would
      // show the old ones, and saving would put them back.
      startTransition(() => {
        router.refresh()
        onDone()
      })
    })
  }

  return (
    <form
      className="my-2 space-y-2 rounded-[9px] border border-(--color-border) p-3"
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <div>
        <label className={label} htmlFor={`${idPrefix}-name`}>
          Quick add name
        </label>
        <input
          className={cn(field, 'px-2.5 py-1.5 text-[14px]')}
          id={`${idPrefix}-name`}
          placeholder="Protein shake"
          maxLength={120}
          required
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <fieldset>
        <legend className="mb-1 text-[12px] text-(--color-ink-2)">
          For one serving, if you know them
        </legend>
        <div className="grid grid-cols-2 gap-2">
          {MACRO_KEYS.map((key) => (
            <div key={key}>
              <label className="text-[12px] text-(--color-ink)" htmlFor={`${idPrefix}-${key}`}>
                {macroFieldLabel(key)}
              </label>
              <input
                className={cn(field, 'px-2.5 py-1.5 text-[14px]')}
                id={`${idPrefix}-${key}`}
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={amounts[key]}
                onChange={(event) => setAmounts((prior) => ({ ...prior, [key]: event.target.value }))}
              />
            </div>
          ))}
        </div>
      </fieldset>
      <fieldset className="text-[13px] text-(--color-ink)">
        <legend className="mb-1 text-[12px] text-(--color-ink-2)">
          When generating a week, add it to reach goals at
        </legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {MEALS.map((meal) => (
            <label key={meal} className="flex cursor-pointer items-center gap-1.5 capitalize">
              <input
                type="checkbox"
                checked={autoMeals.includes(meal)}
                onChange={(event) =>
                  setAutoMeals((prior) =>
                    event.target.checked ? [...prior, meal] : prior.filter((other) => other !== meal),
                  )
                }
              />
              {meal}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label className="text-[12px] text-(--color-ink)" htmlFor={`${idPrefix}-buy`}>
          What to buy, if not its name
        </label>
        <input
          className={cn(field, 'px-2.5 py-1.5 text-[14px]')}
          id={`${idPrefix}-buy`}
          placeholder="apples, almond butter"
          maxLength={200}
          value={buy}
          onChange={(event) => setBuy(event.target.value)}
        />
      </div>
      <label className="flex cursor-pointer items-center gap-1.5 text-[13px] text-(--color-ink)">
        <input type="checkbox" checked={staple} onChange={(event) => setStaple(event.target.checked)} />
        Staple: leave it off the shopping list
      </label>
      {failed && (
        <p className="text-[13px] text-(--color-alert)" role="alert">
          Could not save that.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1">
        <button className={button({ size: 'sm' })} disabled={pending || name.trim() === ''}>
          Save quick add
        </button>
        <button type="button" className={button({ variant: 'ghost', size: 'sm' })} onClick={onDone}>
          Close
        </button>
        {quickAdd && (
          <span className="ml-auto">
            <DeleteButton
              endpoint={`/api/plan/quick-adds/${quickAdd.id}`}
              redirectTo={returnTo}
              confirmLabel="Delete"
              name={`Delete ${quickAdd.name}`}
            />
          </span>
        )}
      </div>
    </form>
  )
}
