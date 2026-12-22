import { db } from './client'
import { getFlyerForWeek } from './flyer'
import { listSales } from './flyerMatch'
import { resolveIngredient, findUnknownNames } from './ingredients'
import { createPlanItem, listWeekRecipes } from './plan'
import { formatSale } from '@/lib/flyer/flyer-shared'
import { calendarDay, startOfWeek } from '@/lib/plan/dates'
import { formatQuantity } from '@/lib/utils'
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

/**
 * The merged ingredients of some recipes. An id given twice is cooked twice,
 * so its ingredients count twice.
 */
async function mergeRecipes(recipeIds: string[], excludeStaples: boolean): Promise<MergedItem[]> {
  const [recipes, stapleRows] = await Promise.all([
    db.recipe.findMany({
      where: { id: { in: recipeIds } },
      include: { ingredients: { include: { ingredient: true } } },
    }),
    excludeStaples ? db.pantryStaple.findMany() : [],
  ])
  const staples = new Set(stapleRows.map((staple) => staple.ingredientId))

  const rows: MergeRow[] = []
  for (const recipe of recipes) {
    const times = recipeIds.filter((id) => id === recipe.id).length
    for (const row of recipe.ingredients) {
      if (staples.has(row.ingredientId)) continue
      const merge: MergeRow = {
        ingredientId: row.ingredientId,
        name: row.ingredient.name,
        category: row.ingredient.category,
        quantity: row.quantity,
        unit: row.unit,
        recipeId: recipe.id,
        rawText: row.rawText,
      }
      for (let i = 0; i < times; i += 1) rows.push(merge)
    }
  }
  return mergeIngredients(rows)
}

/** One merged line as a row to create, with the recipes that wanted it. */
function toItemData(item: MergedItem, sortOrder: number) {
  return {
    ingredientId: item.ingredientId,
    quantity: item.quantity,
    unit: item.unit,
    note: item.rawTexts.join('; '),
    sortOrder,
    sources: { create: item.sourceRecipeIds.map((recipeId) => ({ recipeId })) },
  }
}

export async function generateShoppingList(
  recipeIds: string[],
  opts: { name?: string; excludeStaples?: boolean } = {},
): Promise<string> {
  const merged = await mergeRecipes([...new Set(recipeIds)], opts.excludeStaples ?? false)
  const list = await db.shoppingList.create({
    data: {
      name: opts.name ?? `Shopping list ${new Date().toLocaleDateString()}`,
      items: { create: merged.map(toItemData) },
    },
  })
  return list.id
}

export interface ExistingLine {
  id: string
  ingredientId: string | null
  quantity: number | null
  unit: string | null
  checked: boolean
  changeNote: string | null
  /** False for a line the cook typed, which an update never touches. */
  generated: boolean
}

export interface LineUpdate {
  id: string
  item: MergedItem
  sortOrder: number
  checked: boolean
  changeNote: string | null
}

export interface ListUpdate {
  create: { item: MergedItem; sortOrder: number }[]
  update: LineUpdate[]
  /** Unchecked, and no recipe needs them any more. */
  remove: string[]
  /** Checked, so already bought: kept, though no recipe needs them now. */
  orphaned: string[]
}

/** Converted sums pick up float noise, which is not a bigger quantity. */
const MORE = 1.001

/** What a line says when it was bought and then a recipe wanted more. */
function moreNeeded(line: { quantity: number | null; unit: string | null }): string {
  const was = [formatQuantity(line.quantity), line.unit].filter(Boolean).join(' ')
  return was === '' ? 'More needed' : `More needed: you had ${was}`
}

/**
 * Works out what a week's list needs to match its recipes again, without
 * losing what has been done to it. A line is the same line when the ingredient
 * matches and the units add up. A check survives unless more is now needed,
 * because "bought" was true of the smaller amount only.
 */
export function planListUpdate(existing: ExistingLine[], merged: MergedItem[]): ListUpdate {
  const left = existing.filter((line) => line.generated)
  const plan: ListUpdate = { create: [], update: [], remove: [], orphaned: [] }

  for (const [sortOrder, item] of merged.entries()) {
    const index = left.findIndex(
      (line) => line.ingredientId === item.ingredientId && unitsMerge(line.unit, item.unit),
    )
    if (index === -1) {
      plan.create.push({ item, sortOrder })
      continue
    }
    const [line] = left.splice(index, 1)
    const before =
      line.quantity === null ? null : convertQuantity(line.quantity, line.unit, item.unit)
    const after = item.quantity
    const more = after !== null && (before === null || after > before * MORE)
    const less = before !== null && (after === null || after * MORE < before)

    let { changeNote } = line
    if (more && line.checked) {
      changeNote = moreNeeded(line)
    } else if (less) {
      changeNote = null
    }
    plan.update.push({
      id: line.id, item, sortOrder, checked: line.checked && !more, changeNote,
    })
  }

  for (const line of left) (line.checked ? plan.orphaned : plan.remove).push(line.id)
  return plan
}

const WEEK_OF = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/**
 * Makes the week's shopping list, or brings the one it has up to date with the
 * week's recipes and the current flyer. Null when the week has no list and no
 * recipes to make one from.
 */
export async function syncWeekList(week: Date, now: Date): Promise<string | null> {
  const weekStart = startOfWeek(week)
  const [picks, flyer, existing] = await Promise.all([
    listWeekRecipes(weekStart),
    getFlyerForWeek(weekStart, calendarDay(now)),
    db.shoppingList.findUnique({ where: { weekStart }, include: { items: true } }),
  ])
  const recipeIds = picks.flatMap((pick) => pick.recipeId ?? [])
  if (existing === null && recipeIds.length === 0) return null

  const merged = await mergeRecipes(recipeIds, true)
  const plan = planListUpdate(
    (existing?.items ?? []).map((item) => ({
      ...item,
      // Every generated line carries its recipes' wording and a typed one never
      // does. The recipe links will not do: they go when a recipe is deleted.
      generated: item.note !== null,
    })),
    merged,
  )
  const wasChecked = new Set(existing?.items.flatMap((item) => (item.checked ? item.id : [])))
  // With no usable flyer, sales already on the list stay as they were.
  const sales = flyer && flyer.status !== 'expired' ? (await listSales(flyer)).sales : null
  const saleOf = (ingredientId: string | null) => {
    const item = ingredientId === null ? undefined : sales?.get(ingredientId)
    return { flyerItemId: item?.id ?? null, saleNote: item ? formatSale(item) : null }
  }

  return db.$transaction(
    async (tx) => {
      const listId =
        existing?.id ??
        (await tx.shoppingList.create({
          data: { name: `Week of ${WEEK_OF.format(weekStart)}`, weekStart },
        })).id

      // The plan was made from a read a moment ago, and someone may be in the
      // shop. So a line checked since then is not removed, and a check is only
      // written where the plan takes one away.
      await tx.shoppingListItem.deleteMany({ where: { id: { in: plan.remove }, checked: false } })
      await tx.shoppingItemSource.deleteMany({
        where: {
          shoppingListItemId: { in: [...plan.orphaned, ...plan.update.map((line) => line.id)] },
        },
      })
      for (const { id, item, sortOrder, checked, changeNote } of plan.update) {
        await tx.shoppingListItem.update({
          where: { id },
          data: {
            ...toItemData(item, sortOrder),
            changeNote,
            ...(!checked && wasChecked.has(id) ? { checked } : {}),
          },
        })
      }
      for (const { item, sortOrder } of plan.create) {
        await tx.shoppingListItem.create({ data: { listId, ...toItemData(item, sortOrder) } })
      }

      if (sales) {
        const lines = await tx.shoppingListItem.findMany({ where: { listId } })
        for (const line of lines) {
          const sale = saleOf(line.ingredientId)
          if (sale.flyerItemId === line.flyerItemId && sale.saleNote === line.saleNote) continue
          await tx.shoppingListItem.update({ where: { id: line.id }, data: sale })
        }
      }
      return listId
    },
    { timeout: 30_000 },
  )
}

/**
 * Adds one recipe to a list that already exists. Its amounts go onto the lines
 * already there, and a line that was bought is unchecked if that takes it past
 * what was bought. Adding a recipe the list already has changes nothing.
 *
 * A week's list is worked out from the plan, so there the recipe goes on the
 * plan: a line put straight on the list would be gone at the next update.
 *
 * Null when the list or the recipe does not exist.
 */
export async function addRecipeToList(
  listId: string,
  recipeId: string,
  now: Date,
): Promise<{ added: boolean } | null> {
  const [list, recipe] = await Promise.all([
    db.shoppingList.findUnique({ where: { id: listId }, select: { weekStart: true } }),
    db.recipe.findUnique({ where: { id: recipeId }, select: { title: true, servings: true } }),
  ])
  if (list === null || recipe === null) return null

  if (list.weekStart !== null) {
    const { weekStart } = list
    const planned = (await listWeekRecipes(weekStart)).some((pick) => pick.recipeId === recipeId)
    if (!planned) {
      await createPlanItem({
        weekStart, name: recipe.title, kind: 'recipe', source: 'mangia',
        recipeId, servings: recipe.servings,
      })
    }
    await syncWeekList(weekStart, now)
    return { added: !planned }
  }

  const merged = await mergeRecipes([recipeId], true)
  return db.$transaction(async (tx) => {
    const lines = await tx.shoppingListItem.findMany({
      where: { listId },
      include: { sources: true },
      orderBy: { sortOrder: 'asc' },
    })
    if (lines.some((line) => line.sources.some((source) => source.recipeId === recipeId))) {
      return { added: false }
    }

    let sortOrder = Math.max(-1, ...lines.map((line) => line.sortOrder))
    for (const item of merged) {
      // A typed line has no note, and is left as it was typed.
      const line = lines.find(
        (row) =>
          row.note !== null &&
          row.ingredientId === item.ingredientId &&
          unitsMerge(row.unit, item.unit),
      )
      if (line === undefined) {
        sortOrder += 1
        await tx.shoppingListItem.create({ data: { listId, ...toItemData(item, sortOrder) } })
        continue
      }
      const extra =
        item.quantity === null ? null : convertQuantity(item.quantity, item.unit, line.unit)
      await tx.shoppingListItem.update({
        where: { id: line.id },
        data: {
          quantity: extra === null ? line.quantity : (line.quantity ?? 0) + extra,
          note: [line.note, ...item.rawTexts].filter(Boolean).join('; '),
          sources: { create: { recipeId } },
          ...(line.checked && extra !== null
            ? { checked: false, changeNote: moreNeeded(line) }
            : {}),
        },
      })
    }
    return { added: true }
  })
}

/** Every list, newest first, and whether each already has the recipe on it. */
export async function listsForRecipe(recipeId: string) {
  const lists = await db.shoppingList.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      weekStart: true,
      items: { where: { sources: { some: { recipeId } } }, select: { id: true }, take: 1 },
    },
  })
  return lists.map(({ id, name, weekStart, items }) => ({
    id, name, weekly: weekStart !== null, hasRecipe: items.length > 0,
  }))
}

/** The id of the list a week already has, if any. */
export async function getWeekListId(week: Date): Promise<string | null> {
  const list = await db.shoppingList.findUnique({
    where: { weekStart: startOfWeek(week) },
    select: { id: true },
  })
  return list?.id ?? null
}

export async function getShoppingList(id: string) {
  return db.shoppingList.findUnique({
    where: { id },
    include: {
      items: {
        include: {
          ingredient: true,
          sources: { include: { recipe: true } },
          flyerItem: { include: { flyer: { select: { endsOn: true } } } },
        },
        orderBy: { sortOrder: 'asc' },
      },
    },
  })
}

export async function listShoppingLists() {
  return db.shoppingList.findMany({ orderBy: { createdAt: 'desc' } })
}

export async function toggleItemChecked(
  itemId: string,
  checked: boolean,
): Promise<void> {
  await db.shoppingListItem.update({
    where: { id: itemId },
    // Checking it off again is the answer to "more needed".
    data: checked ? { checked, changeNote: null } : { checked },
  })
}

export async function addManualItem(
  listId: string,
  input: { name: string; quantity?: number | null; unit?: string | null },
) {
  const count = await db.shoppingListItem.count({ where: { listId } })

  // A shopping list is not only food: "batteries" and "foil" belong on it, but
  // creating an Ingredient for them would leak into pantry matching and the
  // unknown-ingredient prompts forever. So the name is only linked when it
  // already resolves to a known ingredient or alias -- checked with a lookup
  // that does not write, unlike resolveIngredient, which creates before it can
  // report isNew. Anything else is kept verbatim as manualText.
  const [unknown] = await findUnknownNames([input.name])
  const ingredient =
    unknown === undefined ? await resolveIngredient(input.name) : null

  return db.shoppingListItem.create({
    data: {
      listId,
      ingredientId: ingredient?.id ?? null,
      manualText: ingredient === null ? input.name.trim() : null,
      quantity: input.quantity ?? null,
      unit: input.unit ?? null,
      sortOrder: count,
    },
    include: { ingredient: true },
  })
}

/**
 * Removes a list and, by cascade, its items and their recipe sources. Returns
 * false when no such list exists, so the route can answer 404.
 */
export async function deleteShoppingList(id: string): Promise<boolean> {
  const { count } = await db.shoppingList.deleteMany({ where: { id } })
  return count > 0
}

/**
 * Drops the items already in the basket, returning how many went so the caller
 * can say. Scoped to the one list: the same ingredient is often checked off on
 * another list that has not been shopped yet.
 */
export async function clearCheckedItems(listId: string): Promise<number> {
  const { count } = await db.shoppingListItem.deleteMany({
    where: { listId, checked: true },
  })
  return count
}
