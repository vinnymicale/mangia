/**
 * What a day's plan comes to for one person. A slot can be more than one serving. An
 * estimate that leaves something out has to say so, so each entry that is not
 * fully counted is carried along by name.
 */

export const MACRO_KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fiber'] as const

export type MacroKey = (typeof MACRO_KEYS)[number]

export const MACRO_LABELS: Record<MacroKey, string> = {
  kcal: 'Calories',
  protein: 'Protein',
  carbs: 'Carbs',
  fat: 'Fat',
  fiber: 'Fiber',
}

/** The label with its unit, for a form. */
export const macroFieldLabel = (key: MacroKey) =>
  key === 'kcal' ? MACRO_LABELS[key] : `${MACRO_LABELS[key]} (g)`

export const NO_MACROS: Macros = { kcal: null, protein: null, carbs: null, fat: null, fiber: null }

/** Null is "not known", which is not the same as zero. */
export type Macros = Record<MacroKey, number | null>

export interface SlotMacros {
  /** For one serving. Null when nothing about it can be counted. */
  macros: Macros | null
  /** Why it is not counted, or not all of it. Null when it is. */
  gap: string | null
}

export interface LaneMacros {
  /** Null when nothing in the lane could be counted. */
  totals: Macros | null
  gaps: { name: string; reason: string }[]
}

export function pickMacros(row: Macros): Macros {
  return { kcal: row.kcal, protein: row.protein, carbs: row.carbs, fat: row.fat, fiber: row.fiber }
}

/** Some number of servings of something. */
export function scaleMacros(macros: Macros, servings: number): Macros {
  return Object.fromEntries(
    MACRO_KEYS.map((key) => [key, macros[key] === null ? null : macros[key] * servings]),
  ) as Macros
}

export function sumLane(entries: ({ name: string } & SlotMacros)[]): LaneMacros {
  const totals: Macros = { ...NO_MACROS }
  const gaps = new Map<string, { name: string; reason: string }>()
  for (const { name, macros, gap } of entries) {
    // Planned for two meals, it still needs saying only once.
    if (gap !== null) gaps.set(`${name}:${gap}`, { name, reason: gap })
    if (macros === null) continue
    for (const key of MACRO_KEYS) {
      if (macros[key] !== null) totals[key] = (totals[key] ?? 0) + macros[key]
    }
  }
  const counted = MACRO_KEYS.some((key) => totals[key] !== null)
  return { totals: counted ? totals : null, gaps: [...gaps.values()] }
}

/** "640 kcal · 38 g protein · 52 g carbs · 28 g fat · 6 g fiber", leaving out what is not known. */
export function formatMacros(macros: Macros): string {
  return MACRO_KEYS.flatMap((key) => {
    const value = macros[key]
    if (value === null) return []
    const amount = Math.round(value).toLocaleString('en-US')
    return [key === 'kcal' ? `${amount} kcal` : `${amount} g ${key}`]
  }).join(' · ')
}
