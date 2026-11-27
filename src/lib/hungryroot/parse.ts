import { z } from 'zod'

/**
 * Hungryroot cart shapes and the payload the bookmarklet hands Mangia.
 *
 * The cart's own taxonomy is three-way: a bundle with a `pairing` is a recipe,
 * loose products are meals or groceries depending on `is_meal`. Quantity lives
 * only on `order_details`, never on the product catalogue.
 */
export interface ImportItem {
  name: string
  quantity: number
  kind: 'recipe' | 'meal' | 'grocery'
}

export interface ImportPayload {
  version: number
  route: 'api' | 'dom'
  exportedAt: string
  items: ImportItem[]
}

export const importPayloadSchema: z.ZodType<ImportPayload> = z.object({
  version: z.number().int().positive(),
  route: z.enum(['api', 'dom']),
  exportedAt: z.string(),
  items: z.array(
    z.object({
      name: z
        .string()
        .transform((s) => s.trim())
        .refine((s) => s.length > 0, 'name must not be blank'),
      quantity: z.number().int().positive(),
      kind: z.enum(['recipe', 'meal', 'grocery']),
    }),
  ),
})

const cartSchema = z.object({
  bundles: z
    .array(
      z.object({
        pairing: z.object({ name: z.string() }).nullish(),
        order_details: z
          .array(
            z.object({
              product_id: z.union([z.string(), z.number()]),
              quantity: z.number(),
            }),
          )
          .nullish(),
      }),
    )
    .nullish(),
  products: z
    .array(
      z.object({
        id: z.union([z.string(), z.number()]),
        name: z.string(),
        is_meal: z.boolean().nullish(),
      }),
    )
    .nullish(),
})

/** Flatten a Hungryroot cart response into importable items. */
export function parseCart(cart: unknown): ImportItem[] {
  const parsed = cartSchema.safeParse(cart)
  if (!parsed.success) return []

  const products = new Map(
    (parsed.data.products ?? []).map((p) => [String(p.id), p]),
  )
  const items: ImportItem[] = []

  for (const bundle of parsed.data.bundles ?? []) {
    if (bundle.pairing) {
      items.push({ name: bundle.pairing.name, quantity: 1, kind: 'recipe' })
      continue
    }
    for (const detail of bundle.order_details ?? []) {
      const product = products.get(String(detail.product_id))
      if (!product) continue
      items.push({
        name: product.name,
        quantity: detail.quantity,
        kind: product.is_meal ? 'meal' : 'grocery',
      })
    }
  }

  return items
}

/**
 * The paste box takes whatever the cook copied: the bookmarklet's wrapper
 * payload, or the cart response itself straight from the network tab. The
 * wrapper names its own route; a bare cart is reported as the bundles route.
 */
export function parseImport(
  payload: unknown,
): { route: string; items: ImportItem[] } | null {
  const wrapped = importPayloadSchema.safeParse(payload)
  if (wrapped.success) return { route: wrapped.data.route, items: wrapped.data.items }

  const items = parseCart(payload)
  if (items.length > 0) return { route: 'bundles', items }

  return null
}
