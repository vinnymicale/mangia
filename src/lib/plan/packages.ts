import { UNIT_BASE_FACTORS, areUnitsCompatible, normalizeUnit } from '@/lib/parsing/units'

/**
 * What is left of something fresh once the week's recipes have taken their
 * share. Stores sell a bag or a bunch, whatever a recipe asks for, and the rest
 * goes off unless another dish wants it.
 */

export interface Amount {
  quantity: number | null
  unit: string | null
}

/**
 * About what one package holds, for things that do not keep. First match wins.
 * Null is counted one by one: half an onion leaves the other half.
 */
const PACKAGES: [RegExp, number, string | null][] = [
  [/\bspinach\b/, 10, 'ounce'],
  [/\barugula|spring mix\b/, 5, 'ounce'],
  [/\bkale salad kit\b/, 11.5, 'ounce'],
  [/\bkale\b/, 10, 'ounce'],
  [/\bbrussels\b/, 9, 'ounce'],
  [/\bcoleslaw\b/, 14, 'ounce'],
  [/\bslaw\b/, 12, 'ounce'],
  [/\b(broccoli|cauliflower) florets\b/, 12, 'ounce'],
  [/\bgreen beans?\b/, 12, 'ounce'],
  [/\basparagus\b/, 16, 'ounce'],
  [/\bmushrooms?\b/, 9, 'ounce'],
  [/\b(grape|cherry) tomato(es)?\b/, 10, 'ounce'],
  [/\bbaby potatoes\b/, 24, 'ounce'],
  [/\bcarrots?\b/, 16, 'ounce'],
  [/\bstir-fry vegetables?\b/, 9, 'ounce'],
  [/\bhummus\b/, 10, 'ounce'],
  [/\bguacamole\b/, 1, 'cup'],
  [/\b(salsa|pico de gallo)\b/, 2, 'cup'],
  [/\bmarinara\b/, 3, 'cup'],
  [/\btzatziki\b/, 1, 'cup'],
  [/\bpesto\b/, 0.75, 'cup'],
  [/\bcoconut milk\b/, 1, 'can'],
  [/\bcanned\b/, 1, 'can'],
  [/\b(cilantro|parsley|basil|dill|mint|chives?|thyme|rosemary)\b/, 1, 'bunch'],
  [/\b(scallions?|green onions?)\b/, 6, null],
  [/\bmini cucumbers?\b/, 6, null],
  [/\btortillas?\b/, 12, null],
  [/\b(lettuce|cabbage|celery)\b/, 1, 'head'],
  [/\b(onion|avocado|cucumber|lime|lemon|bell pepper|zucchini|squash|eggplant)\b/, 1, null],
]

/** Dried and bottled things keep, whatever they are called. */
const KEEPS = /\b(dried|powder|seasoning|juice|frozen|sauce|dressing|vinegar)\b/

/** Less of a package than this is not worth planning a meal around. */
const WORTH_USING = 0.25

/**
 * The share of a package left over, 0 to 1, or null for something that keeps,
 * comes out even, or that nobody can say about.
 */
export function leftOver(name: string, used: Amount[]): number | null {
  if (KEEPS.test(name) || used.length === 0) return null
  const pack = PACKAGES.find(([pattern]) => pattern.test(name))
  if (pack === undefined) return null
  const [, size, packUnit] = pack

  let packages = 0
  for (const { quantity, unit: raw } of used) {
    if (quantity === null) return null
    const unit = raw === null ? null : (normalizeUnit(raw) ?? raw.toLowerCase())
    if (unit === packUnit) packages += quantity / size
    else if (areUnitsCompatible(unit, packUnit)) {
      packages += (quantity * (UNIT_BASE_FACTORS[unit!] ?? 1)) / ((UNIT_BASE_FACTORS[packUnit!] ?? 1) * size)
    }
    // Two spoonfuls out of a bunch of parsley: most of it is left.
    else if (unit === 'tablespoon' || unit === 'teaspoon') packages += 0.2
    else return null
  }
  const left = Math.ceil(packages - 0.001) - packages
  return left >= WORTH_USING ? left : null
}
