import type { PantryStaple } from '@/generated/prisma/client'
import { db } from './client'
import { categorize } from './categories'
import { normalizeIngredientName, resolveIngredient } from './ingredients'

export async function listStaples(): Promise<PantryStaple[]> {
  return db.pantryStaple.findMany({ orderBy: { name: 'asc' } })
}

/** An oil or a seasoning is there to cook with. Anything else is food in itself. */
export type StapleKind = 'seasoning' | 'food'

const stapleKind = (name: string, category: string | null): StapleKind =>
  category === 'Spices' || KEEPS.test(name) || categorize(name) === 'Spices' ? 'seasoning' : 'food'

export async function listStaplesByKind(): Promise<{ id: string; name: string; kind: StapleKind }[]> {
  const rows = await db.pantryStaple.findMany({
    orderBy: { name: 'asc' },
    include: { ingredient: { select: { category: true } } },
  })
  return rows.map(({ id, name, ingredient }) => ({ id, name, kind: stapleKind(name, ingredient.category) }))
}

export async function addStaple(name: string): Promise<PantryStaple & { kind: StapleKind }> {
  const normalized = normalizeIngredientName(name)
  const existing = await db.pantryStaple.findUnique({ where: { name: normalized } })
  if (existing !== null) {
    const { category } = await db.ingredient.findUniqueOrThrow({ where: { id: existing.ingredientId } })
    return { ...existing, kind: stapleKind(normalized, category) }
  }
  // A staple points at the canonical ingredient, because
  // the shopping list excludes staples by ingredient id.
  const ingredient = await resolveIngredient(normalized)
  const staple = await db.pantryStaple.create({
    data: { name: normalized, ingredientId: ingredient.id },
    include: { ingredient: { select: { category: true } } },
  })
  return { ...staple, kind: stapleKind(normalized, staple.ingredient.category) }
}

export async function removeStaple(id: string): Promise<void> {
  await db.pantryStaple.delete({ where: { id } })
}

/** Cupboard things by name, for the many a category does not catch. */
const KEEPS = /\b(oil|seasoning|dried|salt|pepper flakes)\b/

/**
 * Oils, salt and dried seasonings the recipes use that are not staples yet,
 * most used first. Without them as staples, every recipe asks for olive oil.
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
