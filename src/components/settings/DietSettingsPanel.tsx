'use client'

import { useState } from 'react'
import { button, card, field } from '@/components/ui'
import { cn } from '@/lib/utils'
import { DIET_PREFERENCES, MAX_RECIPES_PER_WEEK } from '@/lib/config-shared'
import type { DescribedConfig } from '@/lib/config'
import { Field, Outcome, saveSettings } from './SettingsParts'

type Values = Pick<DescribedConfig, 'plan' | 'diet'>

const PREFERENCE_LABELS: Record<(typeof DIET_PREFERENCES)[number], string> = {
  'high-protein': 'High protein',
  'high-fiber': 'High fiber',
  'low-sugar': 'Low sugar',
}

/** What the weekly shop suggests, and how much of it. */
export function DietSettingsPanel({ initial }: { initial: Values }) {
  const [count, setCount] = useState(String(initial.plan.recipesPerWeek))
  const [required, setRequired] = useState(initial.diet.required.join(', '))
  const [avoid, setAvoid] = useState(initial.diet.avoid.join(', '))
  const [prefer, setPrefer] = useState<string[]>(initial.diet.prefer)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    setError(null)
    setStatus(null)
    const orNull = (text: string) => (text.trim() === '' ? null : text)
    const result = await saveSettings({
      'plan.recipesPerWeek': orNull(count),
      'diet.required': orNull(required),
      'diet.avoid': orNull(avoid),
      'diet.prefer': orNull(prefer.join(',')),
    })
    setBusy(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    // Shown as stored, so a cleared count goes back to the default in view.
    const { plan, diet } = result.config as Values
    setCount(String(plan.recipesPerWeek))
    setRequired(diet.required.join(', '))
    setAvoid(diet.avoid.join(', '))
    setPrefer(diet.prefer)
    setStatus('Saved.')
  }

  return (
    <section className={cn(card, 'space-y-5 p-6')}>
      <div className="space-y-1">
        <h2 className="text-[17px] font-semibold text-(--color-ink)">Weekly shop</h2>
        <p className="text-[13px] text-(--color-ink-2)">
          For the &ldquo;Plan this week&rsquo;s shop&rdquo; page, opened from List. Tags, ingredients and
          preferences are all optional: leave them blank and every recipe can be suggested.
        </p>
      </div>

      <Field
        label="Recipes per week"
        hint="The goal in “2 of 8 picked” on that page, where you can change it for a single week. It does not limit Plan or the shopping list."
      >
        <input
          aria-label="Recipes per week"
          className={cn(field, 'max-w-28')}
          type="number"
          min={1}
          max={MAX_RECIPES_PER_WEEK}
          value={count}
          onChange={(event) => setCount(event.target.value)}
        />
      </Field>
      <Field
        label="Required tags"
        hint="Separate with commas. A recipe missing any of these is not suggested, but can still be added by hand."
      >
        <input
          aria-label="Required tags"
          className={field}
          placeholder="e.g. vegetarian"
          value={required}
          onChange={(event) => setRequired(event.target.value)}
        />
      </Field>
      <Field
        label="Ingredients to avoid"
        hint="Checked against ingredient names only. Read the label on packaged food."
      >
        <input
          aria-label="Ingredients to avoid"
          className={field}
          placeholder="e.g. peanut, shellfish"
          value={avoid}
          onChange={(event) => setAvoid(event.target.value)}
        />
      </Field>
      <Field label="Preferences" hint="These move a recipe up or down the list, and never hide it.">
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {DIET_PREFERENCES.map((preference) => (
            <label key={preference} className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={prefer.includes(preference)}
                onChange={(event) =>
                  setPrefer((current) =>
                    event.target.checked
                      ? [...current, preference]
                      : current.filter((other) => other !== preference),
                  )
                }
              />
              {PREFERENCE_LABELS[preference]}
            </label>
          ))}
        </div>
      </Field>

      <button type="button" className={button()} disabled={busy} onClick={() => void save()}>
        Save
      </button>
      <Outcome error={error} status={status} />
    </section>
  )
}
