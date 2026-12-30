import { paletteSlot } from '@/lib/db/household-shared'

/** The palette as it is on a light page, for a color input, which needs a hex. */
const PALETTE_HEX = ['#2d5e39', '#6b4a12', '#38566e']

/** What a color input shows for someone who has not chosen one. */
export const defaultColor = (sortOrder: number) => PALETTE_HEX[paletteSlot(sortOrder)]

/** Black or white, whichever reads better on a color. */
export function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b
  // Where black and white have the same contrast.
  return light > 0.179 ? '#000000' : '#ffffff'
}

/** One person's colors, as CSS values: `solid` for lines, `fill` and `ink` for the circle. */
export function memberTone(member: { sortOrder: number; color: string | null }) {
  if (member.color !== null) {
    return { solid: member.color, fill: member.color, ink: inkOn(member.color) }
  }
  const slot = paletteSlot(member.sortOrder) + 1
  return { solid: `var(--p${slot})`, fill: `var(--p${slot}-soft)`, ink: `var(--p${slot})` }
}
