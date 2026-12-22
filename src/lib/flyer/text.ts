import { load } from 'cheerio'

/**
 * Flyer text as a person would read it. The feed is WordPress output, so names
 * and prices carry HTML entities ("9.99 &amp; up") and descriptions can carry
 * markup and hard line breaks.
 */
export function cleanText(raw: string | null | undefined): string {
  if (!raw) return ''
  // Most of the feed is plain, and building a document per field adds up.
  const text = /[&<]/.test(raw) ? load(raw, null, false).root().text() : raw
  return text.replace(/\s+/g, ' ').trim()
}
