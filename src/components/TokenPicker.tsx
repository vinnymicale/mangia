'use client'

import { useId, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { looseKey } from '@/lib/names'
import { cn } from '@/lib/utils'

export interface PickerOption {
  name: string
  /** Other names it is found by, shown beside it. */
  aliases?: string[]
}

/** Long enough to browse, short enough to stay quick over a big library. */
const MAX_SHOWN = 50

function matches(options: PickerOption[], query: string): PickerOption[] {
  const key = looseKey(query)
  if (key === '') return options
  const rank = ({ name, aliases = [] }: PickerOption) => {
    const own = looseKey(name)
    if (own === key) return 0
    if (aliases.some((alias) => looseKey(alias) === key)) return 1
    if (own.startsWith(key)) return 2
    if (own.includes(key)) return 3
    return aliases.some((alias) => looseKey(alias).includes(key)) ? 4 : 5
  }
  return options
    .map((option) => ({ option, rank: rank(option) }))
    .filter((row) => row.rank < 5)
    .sort((a, b) => a.rank - b.rank)
    .map((row) => row.option)
}

/**
 * Chooses any number of names from a list, or adds one that is not on it.
 *
 * Adding is only offered when nothing listed is the same name spelled another
 * way: typing "gluten free" finds "gluten-free" and does not offer a second.
 * With `canCreate` off it only chooses, as a filter does.
 */
export function TokenPicker({
  label,
  options,
  value,
  onChange,
  placeholder,
  markNew = false,
  canCreate = true,
}: {
  /** Accessible name of the text box. */
  label: string
  /** In the order to offer them before anything is typed. */
  options: PickerOption[]
  value: string[]
  onChange: (next: string[]) => void
  placeholder?: string
  /** Label the chosen names that are not among the options. */
  markNew?: boolean
  /** Offer to add a name that is not among the options. */
  canCreate?: boolean
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  /** -1 until something is typed or pointed at, so a stray Enter adds nothing. */
  const [active, setActive] = useState(-1)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()

  const typed = query.trim().toLowerCase().replace(/\s+/g, ' ')
  const chosen = new Set(value.map(looseKey))
  const found = matches(options, query)
    .filter((option) => !chosen.has(looseKey(option.name)))
    .slice(0, MAX_SHOWN)
  const known = options.some((option) =>
    [option.name, ...(option.aliases ?? [])].some((name) => looseKey(name) === looseKey(typed)),
  )
  const offerNew = canCreate && looseKey(typed) !== '' && !known && !chosen.has(looseKey(typed))
  const choices = [
    ...found.map((option) => ({ ...option, isNew: false })),
    ...(offerNew ? [{ name: typed, aliases: [], isNew: true }] : []),
  ]
  const current = Math.min(active, choices.length - 1)

  function add(name: string) {
    onChange([...value, name])
    setQuery('')
    setActive(-1)
    input.current?.focus()
  }

  function move(to: number) {
    if (choices.length === 0) return
    const next = (to + choices.length) % choices.length
    setActive(next)
    document.getElementById(`${id}-${next}`)?.scrollIntoView?.({ block: 'nearest' })
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) setOpen(true)
      else move(event.key === 'ArrowDown' ? current + 1 : Math.max(current, 0) - 1)
    } else if (event.key === 'Enter' || (event.key === ',' && typed !== '')) {
      // Never submits the form: here Enter means "that one".
      event.preventDefault()
      if (open && choices[current]) add(choices[current].name)
    } else if (event.key === 'Escape') {
      setOpen(false)
    } else if (event.key === 'Backspace' && query === '' && value.length > 0) {
      onChange(value.slice(0, -1))
    }
  }

  return (
    <div className="relative">
      <div
        className="flex flex-wrap items-center gap-1.5 rounded-[7px] border border-(--color-border) bg-(--color-surface) px-2.5 py-2 transition-[border-color,box-shadow] focus-within:border-(--color-accent) focus-within:ring-[3px] focus-within:ring-(--color-accent-soft) hover:border-(--color-border-hi)"
        onClick={() => input.current?.focus()}
      >
        {value.map((name) => (
          <span
            key={name}
            className="inline-flex items-center gap-1 rounded-[4px] bg-(--color-accent-soft) py-0.5 pr-0.5 pl-2 text-[13px] font-medium text-(--color-accent)"
          >
            {name}
            {markNew && !options.some((option) => looseKey(option.name) === looseKey(name)) && (
              <span className="text-[11px] font-normal text-(--color-ink-2)">new</span>
            )}
            <button
              type="button"
              aria-label={`Remove ${name}`}
              onClick={() => onChange(value.filter((other) => other !== name))}
              className="cursor-pointer rounded-[3px] p-1 hover:bg-(--color-surface)"
            >
              <X className="size-3" aria-hidden />
            </button>
          </span>
        ))}
        <input
          ref={input}
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && current >= 0 ? `${id}-${current}` : undefined}
          autoComplete="off"
          placeholder={value.length === 0 ? placeholder : undefined}
          className="min-w-28 flex-1 bg-transparent px-1 py-0.5 text-sm placeholder:text-(--color-ink-2)/70 outline-none!"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(event.target.value.trim() === '' ? -1 : 0)
            setOpen(true)
          }}
          onClick={() => setOpen(true)}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false)
            // Half a word left in a filter would look like it was filtering.
            if (!canCreate) setQuery('')
          }}
          onKeyDown={onKeyDown}
        />
      </div>

      {open && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          aria-multiselectable
          // Keeps the box focused, so choosing one leaves the list open for the next.
          onMouseDown={(event) => event.preventDefault()}
          className="absolute top-full right-0 left-0 z-30 mt-1.5 max-h-64 overflow-y-auto rounded-[9px] border border-(--color-border) bg-(--color-surface) py-1 shadow-(--shadow-card-hover)"
        >
          {choices.length === 0 && (
            <li className="px-3 py-1.5 text-sm text-(--color-ink-2)">
              {!canCreate && !known && typed !== ''
                ? 'No match.'
                : typed === '' && canCreate
                  ? 'Type to add one.'
                  : 'Already added.'}
            </li>
          )}
          {choices.map((choice, index) => (
            <li
              key={choice.isNew ? '__new' : choice.name}
              id={`${id}-${index}`}
              role="option"
              aria-selected={false}
              onClick={() => add(choice.name)}
              onMouseMove={() => setActive(index)}
              className={cn(
                'flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm',
                index === current && 'bg-(--color-surface-hi)',
                choice.isNew && 'border-t border-(--color-border) text-(--color-accent)',
              )}
            >
              {choice.isNew ? (
                <>
                  <Plus className="size-3.5 shrink-0" aria-hidden />
                  Create “{choice.name}”
                </>
              ) : (
                <>
                  {choice.name}
                  {choice.aliases && choice.aliases.length > 0 && (
                    <span className="truncate text-xs text-(--color-ink-2)">
                      also {choice.aliases.join(', ')}
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {canCreate && !open && typed !== '' && (
        <p className="mt-1 text-xs text-(--color-alert)">
          “{query.trim()}” isn’t added yet. Choose it from the list.
        </p>
      )}
    </div>
  )
}
