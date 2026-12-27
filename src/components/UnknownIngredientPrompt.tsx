'use client'

import { useMemo } from 'react'
import { card } from '@/components/ui'
import { TokenPicker, type PickerOption } from '@/components/TokenPicker'
import { nameSimilarity } from '@/lib/names'
import { cn } from '@/lib/utils'

export interface UnknownIngredientPromptProps {
  /** Names in the recipe the library does not have, as they stand right now. */
  unknown: string[]
  library: PickerOption[]
  /** The library ingredients each unknown name was matched to. */
  matches: Record<string, string[]>
  onChange: (name: string, next: string[]) => void
  /** Whether a name matched to several means any one of them, not all. */
  isChoice: (name: string) => boolean
  onChoice: (name: string, choice: boolean) => void
}

/**
 * Shown on save when a recipe introduces ingredient names the library has
 * never seen. The default is to accept them as new — linking is opt-in, so
 * saving is never blocked on vocabulary bookkeeping.
 */
export function UnknownIngredientPrompt({
  unknown,
  library,
  matches,
  onChange,
  isChoice,
  onChoice,
}: UnknownIngredientPromptProps) {
  if (unknown.length === 0) return null

  return (
    <section className={cn(card, 'border-(--color-accent)/30 bg-(--color-accent-soft)/40 p-5')}>
      <h2 className="text-lg font-bold">New to your library</h2>
      <p className="mt-1.5 max-w-prose text-sm text-(--color-ink-2)">
        These will be added as new ingredients. If you already have one under another name, match
        it. A line can match several, whether it needs them all, like “salt &amp; pepper”, or just
        one, like “potatoes or sweet potatoes”.
      </p>
      <ul className="mt-4 space-y-3">
        {unknown.map((name) => (
          <UnknownRow
            key={name}
            name={name}
            library={library}
            matched={matches[name] ?? []}
            onChange={(next) => onChange(name, next)}
            choice={isChoice(name)}
            onChoice={(choice) => onChoice(name, choice)}
          />
        ))}
      </ul>
    </section>
  )
}

function UnknownRow({ name, library, matched, onChange, choice, onChoice }: {
  name: string
  library: PickerOption[]
  matched: string[]
  onChange: (next: string[]) => void
  choice: boolean
  onChoice: (choice: boolean) => void
}) {
  // Likely matches first, so a near-duplicate is seen without searching for it.
  const options = useMemo(() => {
    const score = new Map(library.map((option) => [option, nameSimilarity(name, option.name)]))
    return [...library].sort((a, b) => score.get(b)! - score.get(a)!)
  }, [library, name])

  return (
    <li className="gap-3 sm:grid sm:grid-cols-[minmax(8rem,14rem)_minmax(0,1fr)] sm:items-start">
      <span className="block py-2 text-sm font-medium break-words">{name}</span>
      <div>
        <TokenPicker
          label={`Same as, for ${name}`}
          placeholder="Add as new, or match to…"
          options={options}
          value={matched}
          onChange={onChange}
          markNew
        />
        {matched.length > 1 && (
          <fieldset className="mt-2 text-sm">
            <legend className="sr-only">What {name} needs</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              <label className="flex items-center gap-2 py-1">
                <input type="radio" checked={!choice} onChange={() => onChoice(false)} />
                All of these
              </label>
              <label className="flex items-center gap-2 py-1">
                <input type="radio" checked={choice} onChange={() => onChoice(true)} />
                Any one of these
              </label>
            </div>
            <p className="mt-1 text-xs text-(--color-ink-2)">
              {choice
                ? `Saved as one line: ${matched[0]}, or ${matched.slice(1).join(' or ')}. Your shopping list uses ${matched[0]}.`
                : `Saved as ${matched.length} lines, each with the same amount and note.`}
            </p>
          </fieldset>
        )}
      </div>
    </li>
  )
}
