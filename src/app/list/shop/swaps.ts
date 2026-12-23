import type { Swap } from '@/lib/plan/suggest'

/** Each `swap=old.new` in the address, oldest first. Anything else is dropped. */
export function parseSwaps(param: string | string[] | undefined): Swap[] {
  return [param ?? []].flat().flatMap((text) => {
    const [from, to, ...rest] = text.split('.')
    return from && to && rest.length === 0 ? [{ from, to }] : []
  })
}

export function shopHref(week: string, swaps: Swap[]): string {
  const params = new URLSearchParams({ week })
  for (const { from, to } of swaps) params.append('swap', `${from}.${to}`)
  return `/list/shop?${params}`
}
