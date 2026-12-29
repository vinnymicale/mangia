/**
 * The parts of the configuration vocabulary that are safe on either side of the
 * client/server boundary: names and shapes, no resolution and no I/O.
 *
 * These live apart from `config.ts` because that module imports the database
 * layer, and a `'use client'` component importing a *value* from it would drag
 * better-sqlite3 into the browser bundle. Types alone are erased at compile
 * time and could have stayed; constants cannot, so the split is by whether a
 * thing survives to runtime rather than by subject.
 */

export const SETTING_KEYS = [
  'llm.provider',
  'llm.apiKey',
  'llm.model',
  'llm.baseUrl',
  'drive.credentials',
  'drive.folderId',
  'drive.intervalHours',
  'drive.keepCount',
  'usda.apiKey',
  'plan.recipesPerWeek',
  'plan.suggestByGoals',
  'diet.required',
  'diet.avoid',
  'diet.prefer',
] as const

export type SettingKey = (typeof SETTING_KEYS)[number]

export const PROVIDERS = ['gemini', 'openai-compatible'] as const

export type ProviderKind = (typeof PROVIDERS)[number]

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen'

/**
 * Gemini models on the free plan that read recipes well, best first. Each has a
 * daily limit of its own, about 20 requests, so together they last much longer
 * than one. The last is the quickest and the least often busy. 3.5 Flash is
 * left out because it counts against 3.6 Flash's limit.
 */
const GEMINI_FALLBACKS = [
  DEFAULT_GEMINI_MODEL,
  'gemini-helium',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
]

/** The models asked, in order: the chosen one, then each of the others. */
export function geminiModelOrder(chosen: string): string[] {
  return [...new Set([chosen.trim() || DEFAULT_GEMINI_MODEL, ...GEMINI_FALLBACKS])]
}

/** Preferences the suggestions know how to score. They rank, and never hide. */
export const DIET_PREFERENCES = ['high-protein', 'high-fiber', 'low-sugar'] as const

export type DietPreference = (typeof DIET_PREFERENCES)[number]

export const MAX_RECIPES_PER_WEEK = 21

/** A comma-separated setting as a clean list: lowercased, no blanks or repeats. */
export function parseList(value: string | null): string[] {
  const parts = (value ?? '').split(',').map((part) => part.trim().toLowerCase().replace(/\s+/g, ' '))
  return [...new Set(parts.filter((part) => part !== ''))]
}
