import type { PantryStaple } from '@/generated/prisma/client'
import { db } from './client'
import { normalizeIngredientName, resolveIngredient } from './ingredients'

export async function listStaples(): Promise<PantryStaple[]> {
  return db.pantryStaple.findMany({ orderBy: { name: 'asc' } })
}

export async function addStaple(name: string): Promise<PantryStaple> {
  const normalized = normalizeIngredientName(name)
  const existing = await db.pantryStaple.findUnique({ where: { name: normalized } })
  if (existing !== null) return existing
  // A staple points at the canonical ingredient, because
  // `generateShoppingList` excludes staples by ingredient id.
  const ingredient = await resolveIngredient(normalized)
  return db.pantryStaple.create({
    data: { name: normalized, ingredientId: ingredient.id },
  })
}

export async function removeStaple(id: string): Promise<void> {
  await db.pantryStaple.delete({ where: { id } })
}

/** Cupboard things by name, for the many a category does not catch. */
const KEEPS = /\b(oil|seasoning|dried|salt|pepper flakes)\b/

/**
 * Oils, salt and dried seasonings the recipes use that are not staples yet,
 * most used first. Without them as staples, every list asks for olive oil.
 */
export async function suggestStaples(limit = 12): Promise<string[]> {
  const [ingredients, staples] = await Promise.all([
    db.ingredient.findMany({
      where: { recipeIngredients: { some: {} } },
      select: { id: true, name: true, category: true, _count: { select: { recipeIngredients: true } } },
    }),
    db.pantryStaple.findMany({ select: { ingredientId: true } }),
  ])
  const have = new Set(staples.map((staple) => staple.ingredientId))
  return ingredients
    .filter((row) => !have.has(row.id) && (row.category === 'Spices' || KEEPS.test(row.name)))
    .sort((a, b) => b._count.recipeIngredients - a._count.recipeIngredients || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((row) => row.name)
}
