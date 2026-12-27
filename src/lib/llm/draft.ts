import { z } from 'zod'
import { parseQuantity } from '@/lib/parsing/fractions'
import { takeQuantity, takeUnit } from '@/lib/parsing/parseIngredient'
import { normalizeUnit } from '@/lib/parsing/units'
import { ModelProblem } from './errors'
import {
  DraftIngredientSchema,
  RecipeDraftSchema,
  type DraftIngredient,
  type RecipeDraft,
} from './types'

const UNREADABLE = 'The AI model sent back an answer Mangia couldn’t read. Trying again often fixes it.'

/** Parses a model's JSON answer, code fences and all. */
export function parseAnswer(raw: string): unknown {
  const text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim()
  if (text === '') {
    throw new ModelProblem('answer', 'The AI model sent back an empty answer. Trying again often fixes it.')
  }
  try {
    return JSON.parse(text)
  } catch {
    throw new ModelProblem('answer', UNREADABLE)
  }
}

/** Names that start with a number of their own: "00 flour", "5 spice powder". */
const NUMBERED_NAME = /^(?:0+\s|\d+[\s-]*(?:spice|bean|grain|up)\b)/i

/**
 * Moves an amount the model left in the name into its own fields, so "2 cups
 * flour" is never saved as an ingredient. The prompt asks for this; models
 * still slip, and the name is what the library and shopping list match on.
 */
export function tidyIngredient(row: DraftIngredient): DraftIngredient {
  let { quantity, unit } = row
  let name = row.ingredient.trim().replace(/\s+/g, ' ')

  if (!NUMBERED_NAME.test(name)) {
    const taken = takeQuantity(name)
    if (taken.quantity !== null && (quantity === null || quantity === taken.quantity)) {
      quantity = taken.quantity
      name = taken.rest
    }
    if (quantity !== null) {
      const found = takeUnit(name)
      if (found.unit !== null && (unit === null || normalizeUnit(unit) === found.unit)) {
        unit = found.unit
        name = found.rest.replace(/^of\s+/i, '')
      }
    }
  }

  return { ...row, quantity, unit: unit === null ? null : (normalizeUnit(unit) ?? unit), ingredient: name }
}

/** "1/2" and "2" as numbers; models do not always keep to the type asked for. */
function looseRow(row: unknown): unknown {
  if (typeof row !== 'object' || row === null) return row
  const { quantity } = row as { quantity?: unknown }
  return typeof quantity === 'string' ? { ...row, quantity: parseQuantity(quantity) } : row
}

function readRows(rows: unknown): (DraftIngredient | null)[] {
  if (!Array.isArray(rows)) return []
  return rows.map((row) => {
    const parsed = DraftIngredientSchema.safeParse(looseRow(row))
    return parsed.success && parsed.data.ingredient.trim() !== '' ? tidyIngredient(parsed.data) : null
  })
}

/** One entry per line sent, so each lands back on the row it came from. */
export function parseLinesAnswer(raw: string): (DraftIngredient | null)[] {
  const answer = parseAnswer(raw)
  // A json_object response may wrap the array under a key.
  const wrapped = answer as { ingredients?: unknown; results?: unknown } | null
  const rows = Array.isArray(answer) ? answer : (wrapped?.ingredients ?? wrapped?.results)
  if (!Array.isArray(rows)) throw new ModelProblem('answer', UNREADABLE)
  return readRows(rows)
}

const count = z.coerce.number().positive().transform(Math.round).pipe(z.number().positive())

/**
 * Reads a recipe out of a model's answer.
 *
 * Lenient field by field: a missing title or a servings of "4-6" is something
 * the cook fixes in the form, not a reason to throw away the ingredients. Only
 * an answer that is not a recipe at all is refused.
 */
export function parseDraft(raw: string): RecipeDraft {
  const answer = parseAnswer(raw)
  const body = (Array.isArray(answer) ? answer[0] : answer) as Record<string, unknown> | null
  if (
    typeof body !== 'object' ||
    body === null ||
    !['title', 'ingredients', 'instructions'].some((key) => key in body)
  ) {
    throw new ModelProblem('answer', UNREADABLE)
  }

  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
  const number = (value: unknown) => count.safeParse(value).data ?? null
  return RecipeDraftSchema.parse({
    title: text(body.title),
    description: text(body.description) || null,
    instructions: Array.isArray(body.instructions)
      ? body.instructions.map(text).filter(Boolean).join('\n')
      : text(body.instructions),
    servings: number(body.servings),
    prepMinutes: number(body.prepMinutes),
    cookMinutes: number(body.cookMinutes),
    ingredients: readRows(body.ingredients).filter((row) => row !== null),
    tags: Array.isArray(body.tags) ? body.tags.map(text).filter(Boolean) : [],
  })
}
