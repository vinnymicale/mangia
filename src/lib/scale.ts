/**
 * Making a recipe for more or fewer people than it is written for. The number
 * wanted travels in the address as `?servings=6`, so the recipe, its cook view
 * and its printed card all agree. A recipe saved without servings counts whole
 * batches instead, as if it were written for one.
 */

/** As many times over as the shopping list allows. */
export const MAX_TIMES = 20

/** Fractions such as 2/3 do not add back up exactly. */
export const EPSILON = 1e-6

export interface Scale {
  /** What the recipe is written for; 1 when it does not say. */
  base: number
  wanted: number
  /** What to multiply every amount by. */
  factor: number
}

export function readScale(
  servings: number | null,
  raw: string | string[] | undefined,
): Scale {
  const base = servings ?? 1
  const asked = typeof raw === 'string' && /^\d{1,4}$/.test(raw) ? Number(raw) : base
  const wanted = Math.min(Math.max(asked, 1), base * MAX_TIMES)
  return { base, wanted, factor: wanted / base }
}

export function scaleQuantity(quantity: number | null, factor: number): number | null {
  return quantity === null ? null : quantity * factor
}

/** "?servings=6", or nothing when the recipe is made as written. */
export function servingsQuery({ base, wanted }: Scale): string {
  return wanted === base ? '' : `?servings=${wanted}`
}

/** "2", "1.5", "0.67" */
export function formatTimes(times: number): string {
  return String(Number(times.toFixed(2)))
}
