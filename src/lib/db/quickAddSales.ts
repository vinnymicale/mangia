import { getFlyerForWeek } from './flyer'
import { formatSale } from '@/lib/flyer/flyer-shared'
import { prepareIngredient, prepareProduct, comparePrepared, type Product } from '@/lib/flyer/match'
import { buyNames } from '@/lib/plan/buy'
import { startOfWeek } from '@/lib/plan/dates'

/** Looks a name up among a flyer's products, the biggest discount first. */
export function productFinder<T extends Product & { percentOff: number | null }>(items: T[]) {
  const products = items
    .map((item) => ({ item, prepared: prepareProduct(item) }))
    .sort((a, b) => (b.item.percentOff ?? 0) - (a.item.percentOff ?? 0))
  return (name: string): T | undefined => {
    const wanted = prepareIngredient(name)
    return products.find(({ prepared }) => comparePrepared(wanted, prepared) === 'yes')?.item
  }
}

/**
 * Quick adds with something on sale for a week, and the price. By the same rules
 * as recipe ingredients, and only where the names leave no doubt.
 */
export async function quickAddSales(
  quickAdds: { id: string; name: string; buy: string | null }[],
  week: Date,
  today: Date,
): Promise<Map<string, string>> {
  const flyer = await getFlyerForWeek(startOfWeek(week), today)
  if (!flyer || flyer.status === 'expired') return new Map()
  const find = productFinder(flyer.items)
  return new Map(
    quickAdds.flatMap((quickAdd) => {
      const [best] = buyNames(quickAdd)
        .flatMap((name) => find(name) ?? [])
        .sort((a, b) => (b.percentOff ?? 0) - (a.percentOff ?? 0))
      return best ? [[quickAdd.id, `${best.name} ${formatSale(best)}`] as const] : []
    }),
  )
}
