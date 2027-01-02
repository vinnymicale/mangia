import { getLatestFlyer } from '@/lib/db/flyer'
import { listFlyerPairings, saveAiVerdicts } from '@/lib/db/flyerMatch'
import type { StoreId } from '@/lib/flyer/stores'
import { nutritionServices } from '@/lib/nutrition/services'

const TIMEOUT_MS = 45_000

/**
 * Puts the flyer's open questions to the model, when there is one, and returns
 * how many it settled. Only the maybes for ingredients some recipe uses go, in
 * one call.
 *
 * Never throws. The flyer is already saved by the time this runs, and without
 * the model the cook simply sees every question.
 */
export async function judgeMaybes(): Promise<number> {
  try {
    const { provider } = await nutritionServices()
    if (!provider) return 0
    const flyer = await getLatestFlyer()
    if (!flyer) return 0

    const open = (await listFlyerPairings(flyer)).filter((pair) => pair.verdict === 'maybe')
    if (open.length === 0) return 0

    let timer: ReturnType<typeof setTimeout> | undefined
    const answers = await Promise.race([
      provider.judgeFlyerPairs(
        open.map(({ ingredient, item }) => ({
          ingredient, product: item.name, description: item.description,
        })),
      ),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('The model took too long.')), TIMEOUT_MS)
      }),
    ]).finally(() => clearTimeout(timer))

    const settled = open.flatMap((pair, i) =>
      answers[i] === null
        ? []
        : [{
            externalId: pair.item.externalId,
            ingredientId: pair.ingredientId,
            verdict: answers[i] ? ('yes' as const) : ('no' as const),
          }],
    )
    await saveAiVerdicts(settled, flyer.store as StoreId)
    return settled.length
  } catch {
    return 0
  }
}
