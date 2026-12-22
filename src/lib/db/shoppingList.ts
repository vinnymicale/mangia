import { db } from './client'
import { categorize } from './categories'
import { getFlyerForWeek } from './flyer'
import { listSales } from './flyerMatch'
import { resolveIngredient, findUnknownNames, normalizeIngredientName } from './ingredients'
import { listWeekRecipes } from './plan'
import { calendarDay, startOfWeek } from '@/lib/plan/dates'
import {
  normalizeUnit,
  areUnitsCompatible,
  UNIT_BASE_FACTORS,
} from '@/lib/parsing/units'

export interface MergeRow {
  ingredientId: string
  name: string
  category: string | null
  quantity: number | null
  unit: string | null
  recipeId: string
  rawText: string
}

export interface MergedItem {
  ingredientId: string
  name: string
  category: string | null
  quantity: number | null
  unit: string | null
  sourceRecipeIds: string[]
  rawTexts: string[]
}

/**
 * Groups rows by ingredient and by unit compatibility. Quantities are
 * converted to the first-seen unit of their group; units from different
 * groups (volume vs. weight) are never converted and stay separate.
 */
export function mergeIngredients(rows: MergeRow[]): MergedItem[] {
  interface Bucket extends MergedItem {
    baseUnit: string | null
  }
  const buckets: Bucket[] = []

  for (const row of rows) {
    // normalizeUnit returns null for tokens it does not recognize, which would
    // otherwise pool every unknown unit -- and genuinely unitless rows -- into
    // one bucket and sum them. Unknown units keep their own identity instead,
    // so they only ever merge with an identical unknown unit.
    const unit = normalizeRow(row.unit)

    const bucket = buckets.find(
      (candidate) =>
        candidate.ingredientId === row.ingredientId && unitsMerge(candidate.baseUnit, unit),
    )

    if (!bucket) {
      buckets.push({
        ingredientId: row.ingredientId,
        name: row.name,
        category: row.category,
        quantity: row.quantity,
        unit,
        baseUnit: unit,
        sourceRecipeIds: [row.recipeId],
        rawTexts: [row.rawText],
      })
      continue
    }

    if (row.quantity !== null) {
      const converted = convertQuantity(row.quantity, unit, bucket.baseUnit)
      bucket.quantity = (bucket.quantity ?? 0) + converted
    }
    if (!bucket.sourceRecipeIds.includes(row.recipeId)) {
      bucket.sourceRecipeIds.push(row.recipeId)
    }
    bucket.rawTexts.push(row.rawText)
  }

  return buckets.map(({ baseUnit: _baseUnit, ...item }) => item)
}

/** Whether two normalized units add up into one line. */
function unitsMerge(a: string | null, b: string | null): boolean {
  return a === null || b === null ? a === b : areUnitsCompatible(a, b)
}

/**
 * Canonical unit name when the token is known, otherwise the cleaned-up raw
 * token so it stays distinct from both other unknown units and unitless rows.
 */
function normalizeRow(raw: string | null): string | null {
  if (raw === null) return null
  const canonical = normalizeUnit(raw)
  if (canonical !== null) return canonical
  const trimmed = raw.trim().toLowerCase()
  return trimmed === '' ? null : trimmed
}

/** Converts within a compatibility group using each unit's base factor. */
function convertQuantity(
  quantity: number,
  from: string | null,
  to: string | null,
): number {
  if (from === null || to === null || from === to) return quantity
  const fromFactor = UNIT_BASE_FACTORS[from]
  const toFactor = UNIT_BASE_FACTORS[to]
  if (fromFactor === undefined || toFactor === undefined) return quantity
  return (quantity * fromFactor) / toFactor
}

/** The one list there is. The migration that made it one gave it this id. */
const LIST_ID = 'list'

async function ensureList(tx: Pick<typeof db, 'shoppingList'>): Promise<void> {
  await tx.shoppingList.upsert({
    where: { id: LIST_ID },
    create: { id: LIST_ID, name: 'Shopping list' },
    update: {},
  })
}

/** Every line, in the order it was added. */
export async function getShoppingList() {
  return db.shoppingListItem.findMany({
    where: { listId: LIST_ID },
    include: {
      ingredient: true,
      sources: { include: { recipe: { select: { id: true, title: true } } } },
    },
    orderBy: { sortOrder: 'asc' },
  })
}

/**
 * Recipes with something still to buy. Once everything a recipe wanted is
 * bought it no longer counts, so it can be added again for another week.
 */
export async function recipesOnList(): Promise<Set<string>> {
  const sources = await db.shoppingItemSource.findMany({
    where: { item: { listId: LIST_ID, checked: false } },
    select: { recipeId: true },
    distinct: ['recipeId'],
  })
  return new Set(sources.map((source) => source.recipeId))
}

/**
 * Puts recipes on the list, staples left off, and returns how many lines that
 * touched. An id given twice is cooked twice, so it counts twice.
 *
 * Amounts are added to a line already there only while it is unbought. A
 * checked line is a record of what is in the basket and stays as it is, so
 * needing more of it starts a new line. A typed line stays as it was typed.
 */
async function addRecipes(recipeIds: string[]): Promise<number> {
  const [recipes, staples] = await Promise.all([
    db.recipe.findMany({
      where: { id: { in: recipeIds } },
      include: { ingredients: { include: { ingredient: true }, orderBy: { sortOrder: 'asc' } } },
    }),
    db.pantryStaple.findMany({ select: { ingredientId: true } }),
  ])
  const always = new Set(staples.map((staple) => staple.ingredientId))
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]))
  // One recipe at a time, so each line knows how much each recipe wanted.
  const wanted = recipeIds.flatMap((recipeId) =>
    mergeIngredients(
      (byId.get(recipeId)?.ingredients ?? [])
        .filter((row) => !always.has(row.ingredientId))
        .map((row) => ({
          ingredientId: row.ingredientId,
          name: row.ingredient.name,
          category: row.ingredient.category,
          quantity: row.quantity,
          unit: row.unit,
          recipeId,
          rawText: row.rawText,
        })),
    ).map((item) => ({ ...item, recipeId })),
  )

  await db.$transaction(
    async (tx) => {
      await ensureList(tx)
      const lines = await tx.shoppingListItem.findMany({
        where: { listId: LIST_ID },
        orderBy: { sortOrder: 'asc' },
      })
      let sortOrder = lines.at(-1)?.sortOrder ?? -1

      for (const { recipeId, ...item } of wanted) {
        const note = item.rawTexts.join('; ')
        const line = lines.find(
          (row) =>
            !row.checked &&
            // Generated lines carry the recipe's wording; typed ones have none.
            row.note !== null &&
            row.ingredientId === item.ingredientId &&
            unitsMerge(row.unit, item.unit),
        )
        if (line === undefined) {
          sortOrder += 1
          lines.push(
            await tx.shoppingListItem.create({
              data: {
                listId: LIST_ID,
                ingredientId: item.ingredientId,
                quantity: item.quantity,
                unit: item.unit,
                note,
                sortOrder,
                sources: { create: { recipeId, quantity: item.quantity } },
              },
            }),
          )
          continue
        }

        const share =
          item.quantity === null ? null : convertQuantity(item.quantity, item.unit, line.unit)
        if (share !== null) line.quantity = (line.quantity ?? 0) + share
        line.note = `${line.note}; ${note}`
        await tx.shoppingListItem.update({
          where: { id: line.id },
          data: { quantity: line.quantity, note: line.note },
        })
        const key = { shoppingListItemId: line.id, recipeId }
        const source = await tx.shoppingItemSource.findUnique({
          where: { shoppingListItemId_recipeId: key },
        })
        const quantity = share === null ? (source?.quantity ?? null) : (source?.quantity ?? 0) + share
        await tx.shoppingItemSource.upsert({
          where: { shoppingListItemId_recipeId: key },
          create: { ...key, quantity },
          update: { quantity },
        })
      }
    },
    { timeout: 30_000 },
  )
  return wanted.length
}

/**
 * Adds one recipe. `already` when it is on the list and not all bought, and
 * `nothing` when everything in it is a staple. Null when there is no such recipe.
 */
export async function addRecipeToList(
  recipeId: string,
): Promise<'added' | 'already' | 'nothing' | null> {
  if ((await db.recipe.count({ where: { id: recipeId } })) === 0) return null
  if ((await recipesOnList()).has(recipeId)) return 'already'
  return (await addRecipes([recipeId])) > 0 ? 'added' : 'nothing'
}

/**
 * Takes a recipe's share back off the unbought lines, and drops the lines
 * nothing else wanted. Bought lines stay. A planned recipe taken off can be put
 * back from its week.
 */
export async function removeRecipeFromList(recipeId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const sources = await tx.shoppingItemSource.findMany({
      where: { recipeId, item: { listId: LIST_ID, checked: false } },
      include: { item: { include: { _count: { select: { sources: true } } } } },
    })
    for (const { item, quantity } of sources) {
      if (item._count.sources === 1) {
        await tx.shoppingListItem.delete({ where: { id: item.id } })
        continue
      }
      const left = item.quantity === null || quantity === null ? item.quantity : item.quantity - quantity
      await tx.shoppingListItem.update({
        where: { id: item.id },
        // Nothing left over means the others gave no amount, only a name.
        data: { quantity: left !== null && left < 0.001 ? null : left },
      })
      await tx.shoppingItemSource.delete({
        where: { shoppingListItemId_recipeId: { shoppingListItemId: item.id, recipeId } },
      })
    }
    const recipe = await tx.recipe.findUnique({ where: { id: recipeId }, select: { title: true } })
    await tx.planItem.updateMany({
      where: { OR: [{ recipeId }, ...(recipe ? [{ recipeId: null, name: recipe.title }] : [])] },
      data: { listedAt: null },
    })
  })
}

/**
 * Puts a week's planned recipes on the list, each once however often this is
 * asked. A recipe already put there from its own page is not added again.
 * Returns how many recipes were new.
 */
export async function addWeekToList(week: Date, now: Date): Promise<number> {
  const [picks, onList] = await Promise.all([listWeekRecipes(week), recipesOnList()])
  const fresh = picks.filter((pick) => pick.recipeId !== null && !pick.listed)
  const fromPlan = new Set(picks.filter((pick) => pick.listed).map((pick) => pick.recipeId))

  const adding: string[] = []
  for (const { recipeId } of fresh) {
    if (recipeId === null) continue
    if (onList.has(recipeId) && !fromPlan.has(recipeId)) {
      // That one is this one. A second helping in the same week still counts.
      fromPlan.add(recipeId)
      continue
    }
    adding.push(recipeId)
  }
  if (adding.length > 0) await addRecipes(adding)
  await db.planItem.updateMany({
    where: { id: { in: fresh.map((pick) => pick.itemId) } },
    data: { listedAt: now },
  })
  return adding.length
}

/** Sale prices running today, by ingredient. Empty with no flyer, or an old one. */
export async function listCurrentSales(now: Date) {
  const today = calendarDay(now)
  const flyer = await getFlyerForWeek(startOfWeek(today), today)
  if (!flyer || flyer.status === 'expired' || flyer.startsOn > today) return null
  return { endsOn: flyer.endsOn, sales: (await listSales(flyer)).sales }
}

export async function toggleItemChecked(itemId: string, checked: boolean): Promise<void> {
  await db.shoppingListItem.update({ where: { id: itemId }, data: { checked } })
}

export async function addManualItem(input: {
  name: string
  quantity?: number | null
  unit?: string | null
}) {
  // A shopping list is not only food: "batteries" and "foil" belong on it, but
  // creating an Ingredient for them would leak into pantry matching and the
  // unknown-ingredient prompts forever. So the name is only linked when it
  // already resolves to a known ingredient or alias -- checked with a lookup
  // that does not write, unlike resolveIngredient, which creates before it can
  // report isNew. Anything else is kept verbatim as manualText.
  const [unknown] = await findUnknownNames([input.name])
  const ingredient = unknown === undefined ? await resolveIngredient(input.name) : null

  return db.$transaction(async (tx) => {
    await ensureList(tx)
    const last = await tx.shoppingListItem.aggregate({
      where: { listId: LIST_ID },
      _max: { sortOrder: true },
    })
    return tx.shoppingListItem.create({
      data: {
        listId: LIST_ID,
        ingredientId: ingredient?.id ?? null,
        manualText: ingredient === null ? input.name.trim() : null,
        quantity: input.quantity ?? null,
        unit: input.unit ?? null,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
      include: { ingredient: true },
    })
  })
}

/** Drops what is already in the basket, returning how many lines went. */
export async function clearCheckedItems(): Promise<number> {
  const { count } = await db.shoppingListItem.deleteMany({
    where: { listId: LIST_ID, checked: true },
  })
  return count
}

/**
 * Where a line is found in the store. Read from its name each time rather than
 * from the ingredient's saved category, which was guessed once when it was
 * created, and so that typed lines are placed too.
 */
export function aisleOf(item: {
  manualText: string | null
  ingredient: { name: string; category: string | null } | null
}): string | null {
  const name = item.ingredient?.name ?? item.manualText ?? ''
  return categorize(normalizeIngredientName(name)) ?? item.ingredient?.category ?? null
}
