import { load } from 'cheerio'
import { storeDirectoryUrl } from '@/lib/config'
import { guardedFetch } from '@/lib/import/fetchGuard'
import type { Branch, StoreLocation } from './stores'
import { cleanText } from './text'

const TIMEOUT_MS = 20_000

/** state/town/street. The directory also lists a delivery page under some. */
export const BRANCH_PATH = /^[a-z]{2}\/[^/?#\s]+\/[^/?#\s]+$/

async function read(path: string): Promise<string> {
  const response = await guardedFetch(`${storeDirectoryUrl()}/${path}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  return response.text()
}

const title = (slug: string) =>
  slug.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')

/** Every Stop & Shop, by town, from its directory's site map. */
export async function listBranches(): Promise<Branch[]> {
  const xml = await read('sitemap.xml')
  const paths = [...xml.matchAll(/<loc>\s*https?:\/\/[^/<]+\/([^<]*?)\s*<\/loc>/g)]
    .map((match) => match[1])
    .filter((path) => BRANCH_PATH.test(path))
  if (paths.length === 0) throw new Error('the store directory has changed')
  return [...new Set(paths)]
    .map((path) => {
      const [state, town, street] = path.split('/')
      return { path, label: `${title(town)}, ${state.toUpperCase()}: ${title(street)}` }
    })
    .sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }))
}

/** One branch's address, from its own page. */
export async function readBranch(path: string): Promise<StoreLocation> {
  const $ = load(await read(path))
  // The page lists nearby branches too, without the itemprops.
  const address = $('[itemprop="address"]').first()
  const street = cleanText(address.find('[itemprop="streetAddress"]').attr('content'))
  const city = cleanText(address.find('[itemprop="addressLocality"]').attr('content'))
  const state = cleanText(address.find('[itemprop="addressRegion"]').text())
  const zip = /^\d{5}/.exec(cleanText(address.find('[itemprop="postalCode"]').text()))?.[0]
  if (!street || !city || !state || !zip) throw new Error('its page does not give an address')
  return { zip, address: { street, city, state } }
}
