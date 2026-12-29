/**
 * What a day's plan comes to for one person. Every slot is one serving. An
 * estimate that leaves something out has to say so, so each entry that is not
 * fully counted is carried along by name.
 */

export const MACRO_KEYS = ['kcal', 'protein', 'carbs', 'fat'] as const

export type MacroKey = (typeof MACRO_KEYS)[number]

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
  return { kcal: row.kcal, protein: row.protein, carbs: row.carbs, fat: row.fat }
}

export function sumLane(entries: ({ name: string } & SlotMacros)[]): LaneMacros {
  const totals: Macros = { kcal: null, protein: null, carbs: null, fat: null }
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

/** "640 kcal · 38 g protein · 52 g carbs · 28 g fat", leaving out what is not known. */
export function formatMacros(macros: Macros): string {
  return MACRO_KEYS.flatMap((key) => {
    const value = macros[key]
    if (value === null) return []
    const amount = Math.round(value).toLocaleString('en-US')
    return [key === 'kcal' ? `${amount} kcal` : `${amount} g ${key}`]
  }).join(' · ')
}
