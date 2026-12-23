import { aisleOf, getShoppingList, listCurrentSales, listPlacements } from '@/lib/db/shoppingList'
import { formatSale } from '@/lib/flyer/flyer-shared'
import type { ShoppingItemView } from '@/components/ShoppingListView'

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** The list as both the screen and the printed page show it. */
export async function getListLines() {
  const [items, current, placed] = await Promise.all([
    getShoppingList(),
    listCurrentSales(new Date()),
    listPlacements(),
  ])

  const lines = items.map((item): ShoppingItemView => {
    const product = item.ingredientId === null ? undefined : current?.sales.get(item.ingredientId)
    return {
      id: item.id,
      name: item.ingredient?.name ?? item.manualText ?? '',
      quantity: item.quantity,
      unit: item.unit,
      checked: item.checked,
      category: aisleOf(item, placed),
      aisleOrder: item.aisleOrder,
      sourceTitles: item.sources.map(({ recipe, times }) =>
        times > 1 ? `${recipe.title} ×${times}` : recipe.title,
      ),
      sale: product && current
        ? { note: formatSale(product), detail: `${product.name}, until ${DAY.format(current.endsOn)}` }
        : null,
    }
  })

  // Only recipes with something left to buy: the rest are finished with.
  const recipes = new Map(
    items
      .filter((item) => !item.checked)
      .flatMap((item) => item.sources.map(({ recipe }) => [recipe.id, recipe] as const)),
  )
  return { lines, recipes: [...recipes.values()] }
}
