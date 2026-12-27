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
}: UnknownIngredientPromptProps) {
  if (unknown.length === 0) return null

  return (
    <section className={cn(card, 'border-(--color-accent)/30 bg-(--color-accent-soft)/40 p-5')}>
      <h2 className="text-lg font-bold">New to your library</h2>
      <p className="mt-1.5 max-w-prose text-sm text-(--color-ink-2)">
        These will be added as new ingredients. If you already have one under another name, match
        it. A line that is really two things, like “salt &amp; pepper”, can match both.
      </p>
      <ul className="mt-4 space-y-3">
        {unknown.map((name) => (
          <UnknownRow
            key={name}
            name={name}
            library={library}
            matched={matches[name] ?? []}
            onChange={(next) => onChange(name, next)}
          />
        ))}
      </ul>
    </section>
  )
}

function UnknownRow({ name, library, matched, onChange }: {
  name: string
  library: PickerOption[]
  matched: string[]
  onChange: (next: string[]) => void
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
          <p className="mt-1 text-xs text-(--color-ink-2)">
            Saved as {matched.length} lines, each with the same amount and note.
          </p>
        )}
      </div>
    </li>
  )
}
