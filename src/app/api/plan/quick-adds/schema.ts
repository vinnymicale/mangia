import { z } from 'zod'

const amount = z.number().finite().nonnegative().nullable().default(null)

export const quickAddSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kcal: amount,
  protein: amount,
  carbs: amount,
  fat: amount,
  fiber: amount,
})
