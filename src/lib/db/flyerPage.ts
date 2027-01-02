import { db } from './client'
import { getLatestFlyer } from './flyer'
import { listFlyerPairings } from './flyerMatch'
import { normalizeIngredientName } from './ingredients'
import { getShoppingList, recipesOnList } from './shoppingList'
import {
  formatSale,
  isHiddenDepartment,
  type FlyerDealView,
  type FlyerPairView,
  type FlyerProductView,
} from '@/lib/flyer/flyer-shared'
import type { StoreId } from '@/lib/flyer/stores'

/** The newest flyer as the Flyer tab shows it, or null when none was ever loaded. */
export async function getFlyerPage() {
  const flyer = await getLatestFlyer()
  if (!flyer) return null

  const [pairings, lines, recipesListed] = await Promise.all([
    listFlyerPairings(flyer),
    getShoppingList(),
    recipesOnList(),
  ])
  const pairs = pairings.map(({ item, ...pair }): FlyerPairView => ({
    ...pair,
    externalId: item.externalId,
    product: item.name,
    url: item.url,
    description: item.description,
    sale: formatSale(item),
  }))
  // A checked line is already in the basket, so more of it can still be added.
  const open = lines.filter((line) => !line.checked)
  const ingredientsListed = new Set(open.map((line) => line.ingredientId))

  const deals = new Map<string, FlyerDealView>()
  for (const pair of pairs) {
    if (pair.verdict !== 'yes') continue
    const deal = deals.get(pair.ingredientId) ?? {
      ingredientId: pair.ingredientId,
      ingredient: pair.ingredient,
      onList: ingredientsListed.has(pair.ingredientId),
      products: [],
      recipes: [],
    }
    deal.products.push(pair)
    deals.set(pair.ingredientId, deal)
  }
  const recipes = await db.recipe.findMany({
    where: { ingredients: { some: { ingredientId: { in: [...deals.keys()] } } } },
    select: {
      id: true, title: true, prepMinutes: true, cookMinutes: true,
      ingredients: { select: { ingredientId: true } },
    },
    orderBy: { title: 'asc' },
  })
  for (const { id, title, prepMinutes, cookMinutes, ingredients } of recipes) {
    const minutes = (prepMinutes ?? 0) + (cookMinutes ?? 0)
    // A recipe can ask for one thing twice, such as butter for pan and sauce.
    for (const ingredientId of new Set(ingredients.map((row) => row.ingredientId))) {
      deals.get(ingredientId)?.recipes.push({ id, title, minutes })
    }
  }

  const shown = flyer.items.filter((item) => !isHiddenDepartment(item.department))
  // Adding a product whose name is a known ingredient puts that on the list
  // instead, so it is looked for under both names.
  const aliases = await db.ingredientAlias.findMany({
    where: { alias: { in: shown.map((item) => normalizeIngredientName(item.name)) } },
  })
  const namesListed = new Set([
    ...open.map((line) => normalizeIngredientName(line.ingredient?.name ?? line.manualText ?? '')),
    ...aliases.filter((row) => ingredientsListed.has(row.ingredientId)).map((row) => row.alias),
  ])
  const products = shown.map((item): FlyerProductView => ({
    externalId: item.externalId,
    name: item.name,
    url: item.url,
    description: item.description,
    department: item.department ?? 'Other',
    sale: formatSale(item),
    onList: namesListed.has(normalizeIngredientName(item.name)),
  }))

  return {
    store: flyer.store as StoreId,
    startsOn: flyer.startsOn,
    endsOn: flyer.endsOn,
    products,
    deals: [...deals.values()],
    // Answered ones stay, so the answer can be taken back.
    questions: pairs.filter((pair) => pair.verdict === 'maybe' || pair.decidedBy !== 'rules'),
    recipesListed: Object.fromEntries(recipesListed),
  }
}
