'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil, Plus } from 'lucide-react'
import { button, field, label } from '@/components/ui'
import { DeleteButton } from '@/components/DeleteButton'
import { cn } from '@/lib/utils'
import { formatMacros, MACRO_KEYS, type MacroKey } from '@/lib/plan/macros'
import type { QuickAdd } from '@/lib/db/quickAdds'

const LABELS: Record<MacroKey, string> = {
  kcal: 'Calories',
  protein: 'Protein (g)',
  carbs: 'Carbs (g)',
  fat: 'Fat (g)',
}

/**
 * Things eaten often that need no recipe. The same list in every week, and
 * nothing here is ever used up.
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

      {quickAdds.length === 0 && editing === null && (
        <p className="text-[13px] text-(--color-ink-2)">
          For things without a recipe, like a protein shake. They stay here every week.
        </p>
      )}

      <ul aria-label="Quick adds" className="divide-y divide-(--color-border)">
        {quickAdds.map((quickAdd) =>
          editing === quickAdd.id ? (
            <li key={quickAdd.id} className="py-1.5">
              <QuickAddForm
                idPrefix={`${weekStart}-${quickAdd.id}`}
                quickAdd={quickAdd}
                returnTo={returnTo}
                onDone={() => setEditing(null)}
              />
            </li>
          ) : (
            <li
              key={quickAdd.id}
              className={cn(
                'flex cursor-grab items-center gap-2 py-1.5 text-[14px] hover:bg-(--color-surface-hi) active:cursor-grabbing',
                selected === quickAdd.id &&
                  'bg-(--color-accent-soft)/50 shadow-[inset_0_0_0_1px_var(--color-accent)]',
              )}
              draggable
              onDragStart={() => onDragStart(quickAdd.id)}
              onDragEnd={onDragEnd}
            >
              <button
                type="button"
                className={cn(
                  'min-w-0 flex-1 cursor-pointer text-left text-(--color-ink) transition-colors hover:text-(--color-accent)',
                  selected === quickAdd.id && 'font-semibold text-(--color-accent)',
                )}
                aria-label={`Select ${quickAdd.name}`}
                onClick={() => onTap(quickAdd.id)}
              >
                {quickAdd.name}
                <span className="block text-[12px] font-normal text-(--color-ink-2)">
                  {formatMacros(quickAdd) || 'No macros entered'}
                </span>
              </button>
              <button
                type="button"
                className={cn(button({ variant: 'ghost', size: 'sm' }), 'shrink-0')}
                aria-label={`Edit ${quickAdd.name}`}
                onClick={() => setEditing(quickAdd.id)}
              >
                <Pencil className="size-3.5" aria-hidden />
              </button>
            </li>
          ),
        )}
      </ul>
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
        body: JSON.stringify({ name, ...macros }),
      }).catch(() => null)
      if (!response?.ok) {
        setFailed(true)
        return
      }
      router.refresh()
      onDone()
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
                {LABELS[key]}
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
