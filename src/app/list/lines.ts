import { aisleOf, getShoppingList, listCurrentSales, listPlacements } from '@/lib/db/shoppingList'
import { normalizeIngredientName } from '@/lib/db/ingredients'
import { formatSale } from '@/lib/flyer/flyer-shared'
import { formatTimes } from '@/lib/scale'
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
    const name = item.ingredient?.name ?? item.manualText ?? ''
    const matched = item.ingredientId === null ? undefined : current?.sales.get(item.ingredientId)
    const product = matched ?? current?.products.get(normalizeIngredientName(name))
    return {
      id: item.id,
      name,
      quantity: item.quantity,
      unit: item.unit,
      checked: item.checked,
      category: aisleOf(item, placed),
      aisleOrder: item.aisleOrder,
      sourceTitles: item.sources.map(({ recipe, times }) =>
        times === 1 ? recipe.title : `${recipe.title} ×${formatTimes(times)}`,
      ),
      sale: product && current
        ? {
            note: formatSale(product),
            // A line added from the flyer already says which product it is.
            detail: `${matched ? `${product.name}, until` : 'Until'} ${DAY.format(current.endsOn)}`,
          }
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
