/**
 * The parts of the household model the browser needs. Separate from
 * `household.ts` so a client component can import the palette maths without
 * pulling the database layer into the bundle -- the same split as
 * `config-shared`.
 */

import type { Macros } from '@/lib/plan/macros'

/** How many colours the lane palette cycles through (--p1..--p3). */
export const PALETTE_SLOTS = 3

/** The palette slot a member at `sortOrder` takes. */
export function paletteSlot(sortOrder: number): number {
  // A negative sortOrder should not land outside the palette: JS % keeps the
  // sign, so normalise before taking it.
  return ((sortOrder % PALETTE_SLOTS) + PALETTE_SLOTS) % PALETTE_SLOTS
}

/** One person the cook plans for, as the client sees them. */
export interface Member {
  id: string
  name: string
  sortOrder: number
  /** How many planned meals would come off the calendar if this one went. */
  slotCount: number
  /** What they aim for in a day. Null for any they have not set. */
  goals: Macros
  /** Their own color as "#rrggbb". Null takes one from their place in the order. */
  color: string | null
}
