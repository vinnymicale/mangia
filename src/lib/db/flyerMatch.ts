import { db } from './client'
import { MARKET_BASKET } from './flyer'
import { comparePrepared, prepareIngredient, prepareProduct, type Verdict } from '@/lib/flyer/match'
import type { FlyerItem } from '@/generated/prisma/client'

export interface FlyerPairing {
  ingredientId: string
  ingredient: string
  item: FlyerItem
  verdict: Verdict
  decidedBy: 'rules' | 'cook' | 'ai'
}

/**
 * Every recipe ingredient set against every product in a flyer, leaving out
 * the pairs the rules turn down. Worked out on each read rather than stored:
 * it takes milliseconds, and a new recipe or a better rule counts at once.
 *
 * A saved answer always beats the rules, so an answered "no" is included too,
 * where it can be changed.
 */
export async function listFlyerPairings(
  flyer: { store: string; items: FlyerItem[] },
): Promise<FlyerPairing[]> {
  const [ingredients, saved] = await Promise.all([
    db.ingredient.findMany({
      where: { recipeIngredients: { some: {} } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
    db.flyerMatch.findMany({ where: { store: flyer.store } }),
  ])
  const answers = new Map(saved.map((row) => [`${row.externalId}:${row.ingredientId}`, row]))
  const products = flyer.items.map((item) => ({ item, prepared: prepareProduct(item) }))

  const pairings: FlyerPairing[] = []
  for (const { id, name } of ingredients) {
    const wanted = prepareIngredient(name)
    for (const { item, prepared } of products) {
      const answer = answers.get(`${item.externalId}:${id}`)
      const verdict = (answer?.verdict as Verdict | undefined) ?? comparePrepared(wanted, prepared)
      if (verdict === 'no' && !answer) continue
      pairings.push({
        ingredientId: id,
        ingredient: name,
        item,
        verdict,
        decidedBy: (answer?.decidedBy as 'cook' | 'ai' | undefined) ?? 'rules',
      })
    }
  }
  return pairings
}

/** Deeper discount first, then the lower price. An unstated discount is last. */
function betterSale(a: FlyerItem, b: FlyerItem): number {
  return (
    (b.percentOff ?? 0) - (a.percentOff ?? 0) ||
    (a.salePrice ?? Infinity) - (b.salePrice ?? Infinity)
  )
}

/** The best certain sale on each ingredient. A maybe is not a sale. */
export async function listSales(
  flyer: { store: string; items: FlyerItem[] },
): Promise<{ sales: Map<string, FlyerItem>; open: number }> {
  const pairings = await listFlyerPairings(flyer)
  const sales = new Map<string, FlyerItem>()
  for (const { ingredientId, item, verdict } of pairings) {
    if (verdict !== 'yes') continue
    const current = sales.get(ingredientId)
    if (!current || betterSale(item, current) < 0) sales.set(ingredientId, item)
  }
  return { sales, open: pairings.filter((pair) => pair.verdict === 'maybe').length }
}

export interface PairKey {
  externalId: string
  ingredientId: string
}

/** The cook's answer, over anything already there. False when the ingredient is gone. */
export async function saveCookVerdict(
  key: PairKey,
  verdict: 'yes' | 'no',
  store = MARKET_BASKET,
): Promise<boolean> {
  if ((await db.ingredient.count({ where: { id: key.ingredientId } })) === 0) return false
  await db.flyerMatch.upsert({
    where: { store_externalId_ingredientId: { store, ...key } },
    create: { store, ...key, verdict, decidedBy: 'cook' },
    update: { verdict, decidedBy: 'cook' },
  })
  return true
}

/** Forgets an answer, so the rules decide again. */
export async function clearVerdict(key: PairKey, store = MARKET_BASKET): Promise<void> {
  await db.flyerMatch.deleteMany({ where: { store, ...key } })
}

/**
 * The model's answers. Never over an existing one: the cook may have answered
 * while the model was still thinking.
 */
export async function saveAiVerdicts(
  answers: (PairKey & { verdict: 'yes' | 'no' })[],
  store = MARKET_BASKET,
): Promise<void> {
  await db.$transaction(
    answers.map(({ externalId, ingredientId, verdict }) =>
      db.flyerMatch.upsert({
        where: { store_externalId_ingredientId: { store, externalId, ingredientId } },
        create: { store, externalId, ingredientId, verdict, decidedBy: 'ai' },
        update: {},
      }),
    ),
  )
}
