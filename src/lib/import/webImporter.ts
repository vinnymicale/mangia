import * as cheerio from 'cheerio'
import { extractJsonLdRecipe } from './jsonld'
import { assertWebUrl, guardedFetch } from './fetchGuard'
import { isEmptyDraft } from './emptyDraft'
import { getProvider } from '@/lib/llm'
import { explainModelError } from '@/lib/llm/errors'
import type { LlmProvider, RecipeDraft } from '@/lib/llm/types'

// Re-exported because the SSRF guard used to live here, and both this importer
// and the video one now share the single copy in fetchGuard.
export { isPrivateAddress } from './fetchGuard'

export interface ImportResult {
  draft: RecipeDraft
  method: 'jsonld' | 'llm'
  sourceUrl: string
}

export interface ImportDeps {
  fetchHtml?: (url: string) => Promise<string>
  provider?: LlmProvider
}

/** Model context is finite; recipe pages carry a lot of unrelated prose. */
const MAX_TEXT_CHARS = 24000

/** Reduces a page to readable text for the model. */
export function htmlToText(html: string): string {
  const $ = cheerio.load(html)
  $('script, style, noscript, svg, nav, footer, header').remove()
  return $.root()
    .text()
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '')
    .join('\n')
}

async function defaultFetchHtml(url: string): Promise<string> {
  const response = await guardedFetch(url)
  return response.text()
}

/** Says why a page could not be opened, in terms of what to do about it. */
function fetchFailure(url: string, detail: string): string {
  const instead = 'You can paste the recipe’s text here instead.'
  const status = Number(/^HTTP (\d{3})/.exec(detail)?.[1])
  if (status === 404 || status === 410) return `There is no page at ${url}. Check the link.`
  if ([401, 402, 403, 429, 451].includes(status)) {
    return `Could not fetch ${url}: the site doesn’t let Mangia read it. ${instead}`
  }
  if (status >= 500) return `Could not fetch ${url}: the site is having trouble. Try again later.`
  return `Could not fetch ${url}: ${detail}`
}

export async function importFromUrl(
  url: string,
  deps: ImportDeps = {},
): Promise<ImportResult> {
  assertWebUrl(url)

  const fetchHtml = deps.fetchHtml ?? defaultFetchHtml

  let html: string
  try {
    html = await fetchHtml(url)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(fetchFailure(url, detail))
  }

  const structured = extractJsonLdRecipe(html)
  // A `Recipe` block needs only a name to parse, and sites that stamp the
  // markup on every page produce plenty with nothing else in them. The prose
  // may still hold the recipe, so an empty block defers to the model.
  if (structured && !isEmptyDraft(structured)) {
    return { draft: structured, method: 'jsonld', sourceUrl: url }
  }

  const provider = deps.provider ?? (await getProvider())
  const text = htmlToText(html).slice(0, MAX_TEXT_CHARS)
  let draft: RecipeDraft
  try {
    draft = await provider.extractRecipe(text)
  } catch (error) {
    console.error('Reading a page failed:', error)
    const problem = explainModelError(error)
    throw new Error(problem.kind === 'refused' ? 'The AI model couldn’t read that page.' : problem.message)
  }
  // The last rung. Returning an empty draft here is how an import came back
  // blank and still reported success, leaving the user a form and no reason.
  if (isEmptyDraft(draft)) {
    throw new Error(`No recipe could be found in ${url}. You can paste the recipe’s text here instead.`)
  }
  return { draft, method: 'llm', sourceUrl: url }
}
