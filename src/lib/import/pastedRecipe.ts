import { QUANTITY_PATTERN } from '@/lib/parsing/fractions'
import { parseIngredientBlob } from '@/lib/parsing/parseIngredient'
import type { OcrDraft } from './ocrStructure'

/** The same shape a photo is read into, for the same form. */
export type PastedDraft = OcrDraft

const EMPTY: PastedDraft = {
  title: '', description: null, instructions: '', notes: null,
  servings: null, prepMinutes: null, cookMinutes: null, ingredients: [], tags: [],
}

type Section = 'ingredients' | 'method' | 'notes'

const HEADINGS: [Section, RegExp][] = [
  ['ingredients', /^(ingredients?|you will need|what you need)$/i],
  ['method', /^(method|directions?|instructions?|steps?|preparation|how to make it)$/i],
  ['notes', /^((recipe |cook'?s )?notes?|tips?|nutrition( facts| information)?)$/i],
]

/** The words of a line, without the bullets and marks around a heading. */
const bare = (line: string) => line.replace(/^[#*_\s]+|[*_:\s]+$/g, '')

function headingOf(line: string): Section | null {
  const text = bare(line)
  return HEADINGS.find(([, pattern]) => pattern.test(text))?.[0] ?? null
}

const STEP_NUMBER = /^(?:step\s*)?\d+\s*[.):]\s+/i
const STEP_LABEL = /^step\s*\d+\s*[.):]?$/i
const BULLET = /^[-*•·▢☐]\s*/

const startsWithAmount = (line: string) =>
  QUANTITY_PATTERN.test(line.replace(BULLET, '')) && !STEP_NUMBER.test(line)

/** A sentence, or too long to be the name of a thing. */
const isProse = (line: string) =>
  STEP_NUMBER.test(line) || (!startsWithAmount(line) && (/[.!]$/.test(line) || line.length > 80))

const DURATION = String.raw`(?:(\d+)\s*(?:hours?|hrs?|h)\b)?\s*(?:(\d+)\s*(?:minutes?|mins?|m)\b)?`
const TIME = new RegExp(String.raw`\b(prep|cook)(?:aration|ing)?(?:\s*time)?\s*:?\s*${DURATION}`, 'gi')
const SERVINGS = /\b(?:serves|servings?|makes|yields?)\s*:?\s*(\d+)|\b(\d+)\s+servings\b/i
const ABOUT = /^(prep|cook|bake|total|active|serves|servings?|makes|yields?|\d+\s+servings)\b/i

/**
 * Times and servings, from a line that gives nothing else. A step such as
 * "Cook for 10 minutes." is a sentence, so it is never taken for one.
 */
function readFacts(line: string, draft: PastedDraft): boolean {
  if (!ABOUT.test(bare(line)) || line.length > 90 || isProse(line)) return false
  let found = false
  for (const [, which, hours, minutes] of line.matchAll(TIME)) {
    const total = Number(hours ?? 0) * 60 + Number(minutes ?? 0)
    if (total === 0) continue
    found = true
    if (which.toLowerCase() === 'prep') draft.prepMinutes ??= total
    else draft.cookMinutes ??= total
  }
  const servings = line.match(SERVINGS)
  if (servings) {
    found = true
    draft.servings ??= Number(servings[1] ?? servings[2]) || null
  }
  return found || /^total\b/i.test(bare(line))
}

const joined = (lines: string[]) => (lines.length === 0 ? null : lines.join('\n'))

/**
 * Splits pasted text into a recipe, with no model call. It may be a whole
 * recipe, with or without headings, or only its ingredients. Anything it cannot
 * place goes in the notes, so nothing pasted is lost.
 */
export function structurePastedText(text: string): PastedDraft {
  const lines = text.replace(/\r/g, '').split('\n').map((line) => line.trim())
  const filled = lines.filter((line) => line !== '')
  const draft: PastedDraft = { ...EMPTY }
  if (filled.length === 0) return draft

  const headed = filled.some((line) => headingOf(line) !== null)
  const firstAmount = filled.findIndex(startsWithAmount)
  if (!headed && !filled.some(isProse) && (firstAmount === 0 || firstAmount === -1)) {
    // Nothing but short lines, and none in front of the first amount that could
    // be a title: a list of ingredients.
    return { ...draft, ingredients: parseIngredientBlob(text) }
  }

  const ingredients: string[] = []
  const method: string[] = []
  const notes: string[] = []
  const about: string[] = []
  let section: Section | null = null

  lines.forEach((line, index) => {
    if (line === '') return
    const heading = headingOf(line)
    if (heading !== null) {
      section = heading
      return
    }
    if (draft.title === '' && section === null && ingredients.length === 0 && !isProse(line) && !startsWithAmount(line)) {
      if (!readFacts(line, draft)) draft.title = bare(line)
      return
    }
    if (section !== 'notes' && readFacts(line, draft)) return

    if (section === null) {
      if (headed) about.push(line)
      else if (startsWithAmount(line)) {
        section = 'ingredients'
        ingredients.push(line)
      } else about.push(line)
      return
    }
    // Without headings the method starts at the first sentence, or at a block
    // of lines with no amount among them.
    if (!headed && section === 'ingredients') {
      const end = lines.indexOf('', index)
      const block = lines.slice(index, end === -1 ? undefined : end)
      if (isProse(line) || (lines[index - 1] === '' && !block.some(startsWithAmount))) {
        section = 'method'
      }
    }
    if (section === 'ingredients') {
      // "For the sauce:" names a group, and is not something to buy.
      if (line.endsWith(':')) notes.push(line)
      else ingredients.push(line.replace(BULLET, ''))
    } else if (section === 'method') {
      if (!STEP_LABEL.test(line)) method.push(line.replace(STEP_NUMBER, '').replace(BULLET, ''))
    } else notes.push(line)
  })

  // With neither part found, what was read is only text about something.
  const found = ingredients.length > 0 || method.length > 0
  return {
    ...draft,
    description: found ? joined(about) : null,
    ingredients: parseIngredientBlob(ingredients.join('\n')),
    instructions: method.join('\n'),
    notes: joined(found ? notes : [...about, ...notes]),
  }
}

/**
 * The address in what was pasted, when it is a link rather than a recipe. A
 * phone's share button often puts a few words around it.
 */
export function findLink(text: string): string | null {
  const trimmed = text.trim()
  if (trimmed.includes('\n') || trimmed.length > 500) return null
  const links = trimmed.match(/https?:\/\/\S+/gi) ?? []
  if (links.length === 1) return links[0]
  return /^[\w-]+(\.[\w-]+)+\/\S*$/.test(trimmed) ? `https://${trimmed}` : null
}
