import { z } from 'zod'
import { MEALS } from '@/app/plan/window'

const amount = z.number().finite().nonnegative().nullable().default(null)

export const quickAddSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kcal: amount,
  protein: amount,
  carbs: amount,
  fat: amount,
  fiber: amount,
  // Left out, they stay as they are.
  staple: z.boolean().optional(),
  buy: z.string().trim().max(200).transform((text) => text || null).nullable().optional(),
  autoMeals: z.array(z.enum(MEALS)).optional(),
})
