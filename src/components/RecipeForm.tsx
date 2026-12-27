'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { IngredientReviewTable } from './IngredientReviewTable'
import { TokenPicker, type PickerOption } from './TokenPicker'
import { UnknownIngredientPrompt } from './UnknownIngredientPrompt'
import { button, field, label as labelClass } from '@/components/ui'
import { looseKey, normalizeIngredientName, noteAlternatives, offersChoice } from '@/lib/names'
import { cn } from '@/lib/utils'
import type { ParsedIngredient } from '@/lib/parsing/types'
import type { NutritionOverride } from '@/lib/db/nutrition'
import { fromDraft, toDraft } from '@/lib/nutrition/format'
import { hasAnyNutrient } from '@/lib/nutrition/types'
import { NutrientFields } from './nutrition/NutrientFields'

export interface RecipeFormValue {
  id?: string
  title: string
  description: string | null
  instructions: string
  notes: string | null
  servings: number | null
  prepMinutes: number | null
  cookMinutes: number | null
  sourceUrl: string | null
  ingredients: ParsedIngredient[]
  tags: string[]
  /**
   * The photo this recipe was read from, base64, when the cook chose to keep
   * it. Part of the value rather than a separate prop because `save` posts the
   * whole value, so it rides along with no change to the submit path. Ignored
   * on an edit: the API drops it on PUT.
   */
  photo?: { data: string; mimeType: string } | null
  /**
   * Per-serving values that replace the estimate. Sent on every save, so
   * blanking all seven on an edit clears a stored override.
   */
  nutritionOverride?: NutritionOverride | null
}

export const EMPTY_RECIPE: RecipeFormValue = {
  title: '', description: null, instructions: '', notes: null, servings: null,
  prepMinutes: null, cookMinutes: null, sourceUrl: null,
  ingredients: [], tags: [], photo: null, nutritionOverride: null,
}

function toIntOrNull(raw: string): number | null {
  const value = Number.parseInt(raw, 10)
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** The rows worth saving, trimmed: a line left entirely blank is not one. */
function filledRows(rows: ParsedIngredient[]): ParsedIngredient[] {
  return rows
    .map((row) => ({
      ...row,
      ingredient: row.ingredient.trim(),
      unit: row.unit?.trim() || null,
      note: row.note?.trim() || null,
    }))
    .filter((row) => row.ingredient !== '' || row.quantity !== null || row.unit || row.note)
}

/** Names in the recipe that the library has under no name or alias. */
function unknownNames(rows: ParsedIngredient[], library: PickerOption[]): string[] {
  const known = new Set(library.flatMap((entry) => [entry.name, ...(entry.aliases ?? [])]))
  const names = rows.map((row) => normalizeIngredientName(row.ingredient))
  return [...new Set(names)].filter((name) => name !== '' && !known.has(name))
}

/** Spells each tag the way the library already does, dropping any repeats. */
function alignTags(tags: string[], existing: PickerOption[]): string[] {
  const names = new Map(existing.map((tag) => [looseKey(tag.name), tag.name]))
  const exact = new Set(existing.map((tag) => tag.name))
  return [
    ...new Set(
      tags.map((tag) => {
        const name = tag.trim().toLowerCase()
        return exact.has(name) ? name : (names.get(looseKey(name)) ?? name)
      }),
    ),
  ]
}

/**
 * `above` is rendered inside the form, before the first field -- the photo
 * import shows the original card there so the source stays next to what was
 * read from it while the parse is corrected.
 */
export function RecipeForm({
  initial,
  above,
}: {
  initial: RecipeFormValue
  above?: React.ReactNode
}) {
  const router = useRouter()
  const [value, setValue] = useState(initial)
  const [cleaningUp, setCleaningUp] = useState(false)
  const [tagOptions, setTagOptions] = useState<PickerOption[]>([])
  /** Read on the first save attempt; null until then, which hides the prompt. */
  const [library, setLibrary] = useState<PickerOption[] | null>(null)
  const [matches, setMatches] = useState<Record<string, string[]>>({})
  /** Whether several matches are a choice of one; unset, the line's wording decides. */
  const [choices, setChoices] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nutrition, setNutrition] = useState(() => toDraft(initial.nutritionOverride ?? null))
  const [nutritionNote, setNutritionNote] = useState(initial.nutritionOverride?.note ?? '')

  // Worked out from the rows as they are, so renaming or deleting a line above
  // changes the prompt with it.
  const unknown = useMemo(
    () => (library === null ? [] : unknownNames(value.ingredients, library)),
    [library, value.ingredients],
  )

  function isChoice(name: string): boolean {
    return (
      choices[name] ??
      value.ingredients.some(
        (row) =>
          normalizeIngredientName(row.ingredient) === name && offersChoice(row.ingredient, row.note),
      )
    )
  }

  useEffect(() => {
    let stale = false
    void (async () => {
      try {
        const rows = await (await fetch('/api/tags')).json()
        if (stale || !Array.isArray(rows)) return
        const options = rows.map((row: { name: string }) => ({ name: row.name }))
        setTagOptions(options)
        // An import brings its own spelling of tags the library already has.
        setValue((current) => ({ ...current, tags: alignTags(current.tags, options) }))
      } catch {
        // The picker still takes a typed tag without the list.
      }
    })()
    return () => {
      stale = true
    }
  }, [])

  function patch(next: Partial<RecipeFormValue>) {
    setValue((current) => ({ ...current, ...next }))
  }

  async function cleanUp(indexes: number[]) {
    setCleaningUp(true)
    setError(null)
    try {
      const lines = indexes.map((i) => value.ingredients[i].rawText || value.ingredients[i].ingredient)
      const response = await fetch('/api/clean-ingredients', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ lines }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Clean-up failed.')

      const next = [...value.ingredients]
      indexes.forEach((target, position) => {
        const cleaned = body.ingredients[position]
        // Keep the original text no matter what the model returned.
        if (cleaned) next[target] = { ...cleaned, rawText: next[target].rawText }
      })
      patch({ ingredients: next })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setCleaningUp(false)
    }
  }

  async function save() {
    const nutrients = fromDraft(nutrition)
    if (!nutrients) {
      setError('Each nutrition value must be a number of 0 or more.')
      return
    }
    const nutritionOverride = hasAnyNutrient(nutrients)
      ? { ...nutrients, note: nutritionNote.trim() === '' ? null : nutritionNote.trim() }
      : null

    const rows = filledRows(value.ingredients)
    const unnamed = rows.find((row) => row.ingredient === '')
    if (unnamed) {
      setError('One of the ingredient lines has no ingredient. Name it or remove the line.')
      return
    }

    setSaving(true)
    setError(null)
    try {
      // First save attempt checks the vocabulary; the user confirms, then saves.
      if (library === null) {
        const check = await fetch('/api/ingredients/names')
        const found = await check.json()
        if (!check.ok) throw new Error(found.error ?? 'Your ingredients could not be read.')
        setLibrary(found.ingredients)
        if (unknownNames(rows, found.ingredients).length > 0) {
          setSaving(false)
          return
        }
      }

      // One match is another name for the same thing, and is remembered. Several
      // are either a choice, kept as one line that names the others in its note,
      // or several ingredients, which become a line each.
      const matchesFor = (name: string) => (unknown.includes(name) ? (matches[name] ?? []) : [])
      const aliases = unknown.flatMap((name) => {
        const [canonical, ...more] = matchesFor(name)
        return canonical && more.length === 0 ? [{ alias: name, canonical }] : []
      })
      const ingredients = rows.flatMap((row) => {
        const name = normalizeIngredientName(row.ingredient)
        const matched = matchesFor(name)
        if (matched.length < 2) return [row]
        if (!isChoice(name)) return matched.map((ingredient) => ({ ...row, ingredient }))
        const [ingredient, ...others] = matched
        return [{ ...row, ingredient, note: noteAlternatives(row.note, others) }]
      })

      const response = await fetch(
        value.id ? `/api/recipes/${value.id}` : '/api/recipes',
        {
          method: value.id ? 'PUT' : 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...value, ingredients, nutritionOverride, aliases }),
        },
      )
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Save failed.')
      router.push(`/recipes/${value.id ?? body.id}`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      setSaving(false)
    }
  }

  return (
    <form
      className="space-y-7"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      {above}

      {/* What goes in on the left, what to do with it on the right; one column
          below xl, in the same order. */}
      <div className="space-y-7 xl:grid xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] xl:items-start xl:gap-10 xl:space-y-0">
      <div className="space-y-7">

      <label className="block max-w-2xl xl:max-w-none">
        <span className={labelClass}>Title</span>
        <input
          required
          className={cn(field, 'mt-1.5')}
          value={value.title}
          onChange={(event) => patch({ title: event.target.value })}
        />
      </label>

      {/* The description is what the browse card shows under the title, so it
          needs to be editable here rather than only ever set by an import. */}
      <label className="block max-w-2xl xl:max-w-none">
        <span className={labelClass}>Description</span>
        <textarea
          rows={3}
          placeholder="A short, appetizing description…"
          className={cn(field, 'mt-1.5 leading-relaxed')}
          value={value.description ?? ''}
          onChange={(event) =>
            patch({ description: event.target.value === '' ? null : event.target.value })
          }
        />
      </label>

      <div className="grid max-w-xl gap-4 sm:grid-cols-3">
        <label className="block">
          <span className={labelClass}>Servings</span>
          <input
            inputMode="numeric"
            className={cn(field, 'mt-1.5')}
            defaultValue={value.servings ?? ''}
            onChange={(event) => patch({ servings: toIntOrNull(event.target.value) })}
          />
        </label>
        <label className="block">
          <span className={labelClass}>Prep (min)</span>
          <input
            inputMode="numeric"
            className={cn(field, 'mt-1.5')}
            defaultValue={value.prepMinutes ?? ''}
            onChange={(event) => patch({ prepMinutes: toIntOrNull(event.target.value) })}
          />
        </label>
        <label className="block">
          <span className={labelClass}>Cook (min)</span>
          <input
            inputMode="numeric"
            className={cn(field, 'mt-1.5')}
            defaultValue={value.cookMinutes ?? ''}
            onChange={(event) => patch({ cookMinutes: toIntOrNull(event.target.value) })}
          />
        </label>
      </div>

      <fieldset>
        <legend className={labelClass}>Ingredients</legend>
        <div className="mt-2">
          <IngredientReviewTable
            value={value.ingredients}
            onChange={(ingredients) => patch({ ingredients })}
            onCleanUp={(indexes) => void cleanUp(indexes)}
            cleaningUp={cleaningUp}
          />
        </div>
      </fieldset>
      </div>

      <div className="space-y-7">

      <label className="block">
        <span className={labelClass}>Instructions</span>
        <textarea
          rows={14}
          className={cn(field, 'mt-1.5')}
          value={value.instructions}
          onChange={(event) => patch({ instructions: event.target.value })}
        />
      </label>

      {/* Notes are the cook's own record -- what they changed, what to do
          differently next time -- so they sit apart from the method rather
          than being folded into it. */}
      <label className="block">
        <span className={labelClass}>Notes</span>
        <textarea
          rows={4}
          placeholder="Halved the salt. Needed 10 more minutes…"
          className={cn(field, 'mt-1.5 leading-relaxed')}
          value={value.notes ?? ''}
          onChange={(event) =>
            patch({ notes: event.target.value === '' ? null : event.target.value })
          }
        />
      </label>

      <div>
        <span className={labelClass}>Tags</span>
        <div className="mt-1.5">
          <TokenPicker
            label="Tags"
            placeholder="Choose or create tags"
            options={tagOptions}
            value={value.tags}
            onChange={(tags) => patch({ tags })}
            markNew={tagOptions.length > 0}
          />
        </div>
      </div>

      {/* Only for a recipe whose real figures are known -- a label, a source
          page. Left empty, the recipe page estimates from the ingredients. */}
      <details>
        <summary className={cn(labelClass, 'cursor-pointer select-none')}>
          Nutrition (optional)
        </summary>
        <div className="mt-3 max-w-2xl space-y-3">
          <p className="text-sm text-(--color-ink-2)">
            Per serving. Filled in, these replace the estimate from the ingredients.
          </p>
          <NutrientFields value={nutrition} onChange={setNutrition} />
          <label className="block">
            <span className="text-xs font-semibold text-(--color-ink-2)">Note</span>
            <input
              className={cn(field, 'mt-1 px-2.5 py-1.5 text-sm')}
              placeholder="From the package label"
              value={nutritionNote}
              onChange={(event) => setNutritionNote(event.target.value)}
            />
          </label>
        </div>
      </details>
      </div>
      </div>

      <UnknownIngredientPrompt
        unknown={unknown}
        library={library ?? []}
        matches={matches}
        onChange={(name, next) => setMatches((current) => ({ ...current, [name]: next }))}
        isChoice={isChoice}
        onChoice={(name, choice) => setChoices((current) => ({ ...current, [name]: choice }))}
      />

      {error && (
        <p
          role="alert"
          className="rounded-lg bg-(--color-alert-soft) px-4 py-3 text-sm text-(--color-alert)"
        >
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={saving || value.title.trim() === ''}
        className={button({ size: 'lg' })}
      >
        {saving ? 'Saving…' : unknown.length > 0 ? 'Confirm and save' : 'Save recipe'}
      </button>
    </form>
  )
}
