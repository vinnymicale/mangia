import type { Prisma } from '@/generated/prisma/client'
import { db } from './client'
import { categorize } from './categories'
import { getFlyerForWeek } from './flyer'
import { listSales } from './flyerMatch'
import { productFinder } from './quickAddSales'
import { resolveIngredient, findUnknownNames, normalizeIngredientName } from './ingredients'
import { listWeekRecipes, titleKey } from './plan'
import { calendarDay, startOfWeek } from '@/lib/plan/dates'
import { buyNames } from '@/lib/plan/buy'
import { UNPLACED, moveLine } from '@/lib/list-shared'
import { EPSILON } from '@/lib/scale'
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

type Tx = Prisma.TransactionClient

/** The one list there is. The migration that made it one gave it this id. */
const LIST_ID = 'list'

/**
 * Checking what is there and adding to it are one transaction, so two people
 * pressing at once do not both add. A full week is a lot of writes.
 */
const SLOW = { timeout: 30_000, maxWait: 30_000 }

async function ensureList(tx: Tx): Promise<void> {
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

interface RecipeProgress {
  state: 'unbought' | 'started' | 'leftover'
  times: number
}

/**
 * How far along each recipe with something still to buy is:
 *
 * - `unbought`: every line it wanted is there and unchecked.
 * - `started`: every line is there, some of them checked.
 * - `leftover`: some were bought and cleared, so that shop is over and what
 *   remains is what nobody bought, such as salt that was in the cupboard.
 *
 * `times` is how many times over the recipe is there in full, bought or not.
 */
async function recipeProgress(
  tx: Tx,
): Promise<Map<string, RecipeProgress>> {
  const sources = await tx.shoppingItemSource.findMany({
    where: { item: { listId: LIST_ID } },
    include: { item: true },
  })
  const open = new Set(sources.filter((s) => !s.item.checked).map((s) => s.recipeId))
  const [rows, staples] = await Promise.all([
    tx.recipeIngredient.findMany({
      where: { recipeId: { in: [...open] } },
      select: { recipeId: true, ingredientId: true },
    }),
    tx.pantryStaple.findMany({ select: { ingredientId: true } }),
  ])
  const always = new Set(staples.map((staple) => staple.ingredientId))

  return new Map(
    [...open].map((recipeId): [string, RecipeProgress] => {
      const own = sources.filter((s) => s.recipeId === recipeId)
      const there = new Set(own.map((s) => s.item.ingredientId))
      const whole = rows.every(
        (row) =>
          row.recipeId !== recipeId || always.has(row.ingredientId) || there.has(row.ingredientId),
      )
      if (!whole) return [recipeId, { state: 'leftover', times: 1 }]
      // The least of anything it uses: more than that is left from another week.
      const wanted = rows.filter(
        (row) => row.recipeId === recipeId && !always.has(row.ingredientId),
      )
      const counts = tally(own)
        .filter((group) => wanted.some((row) => row.ingredientId === group.ingredientId))
        .map((group) => group.times)
      const times = counts.length === 0 ? 1 : Number(Math.min(...counts).toFixed(6))
      const state = own.some((s) => s.item.checked) ? 'started' : 'unbought'
      return [recipeId, { state, times }]
    }),
  )
}

type Source = Prisma.ShoppingItemSourceGetPayload<{ include: { item: true } }>

/**
 * One recipe's lines, put together where they are the same thing. An ingredient
 * is on two lines when some was bought before more was needed.
 */
function tally(sources: Source[]) {
  const groups: {
    ingredientId: string | null
    unit: string | null
    times: number
    sources: Source[]
  }[] = []
  for (const source of sources) {
    const { ingredientId, unit } = source.item
    const group = groups.find(
      (other) => other.ingredientId === ingredientId && unitsMerge(other.unit, unit),
    )
    if (group) {
      group.times += source.times
      group.sources.push(source)
    } else {
      groups.push({ ingredientId, unit, times: source.times, sources: [source] })
    }
  }
  return groups
}

/**
 * Recipes being shopped for, and how many times over. One whose shop is over no
 * longer counts, so it can be added again for another week.
 */
export async function recipesOnList(tx: Tx = db): Promise<Map<string, number>> {
  const progress = await recipeProgress(tx)
  return new Map(
    [...progress].flatMap(([id, { state, times }]) =>
      state === 'leftover' ? [] : [[id, times] as const],
    ),
  )
}

/**
 * Puts recipes on the list, staples left off, and returns how many lines that
 * touched. A recipe given twice is cooked twice, so it counts twice.
 *
 * Amounts are added to a line already there only while it is unbought. A
 * checked line is a record of what is in the basket and stays as it is, so
 * needing more of it starts a new line. A typed line stays as it was typed.
 *
 * `short` can ask for less of an ingredient there is already some of, or none.
 */
async function addRecipes(
  tx: Tx,
  wantedRecipes: { recipeId: string; times: number }[],
  short: (item: MergedItem, times: number) => number = (_item, times) => times,
): Promise<number> {
  const [recipes, staples] = await Promise.all([
    tx.recipe.findMany({
      where: { id: { in: wantedRecipes.map((entry) => entry.recipeId) } },
      include: { ingredients: { include: { ingredient: true }, orderBy: { sortOrder: 'asc' } } },
    }),
    tx.pantryStaple.findMany({ select: { ingredientId: true } }),
  ])
  const always = new Set(staples.map((staple) => staple.ingredientId))
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]))
  // One recipe at a time, so each line knows how much each recipe wanted.
  const wanted = wantedRecipes.flatMap(({ recipeId, times }) =>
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
    )
      .map((item) => {
        const count = short(item, times)
        const quantity = item.quantity === null ? null : item.quantity * count
        return { ...item, quantity, recipeId, count }
      })
      .filter((item) => item.count > EPSILON),
  )

    await ensureList(tx)
    const lines = await tx.shoppingListItem.findMany({
      where: { listId: LIST_ID },
      orderBy: { sortOrder: 'asc' },
    })
    let sortOrder = lines.at(-1)?.sortOrder ?? -1

    for (const { recipeId, count, ...item } of wanted) {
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
              sources: { create: { recipeId, quantity: item.quantity, times: count } },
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
        create: { ...key, quantity, times: count },
        update: { quantity, times: { increment: count } },
      })
    }
  return wanted.length
}

/**
 * Adds one recipe, `times` over. `already` when it is on the list and not yet shopped for, and
 * `nothing` when everything in it is a staple. Null when there is no such recipe.
 */
export async function addRecipeToList(
  recipeId: string,
  times = 1,
): Promise<'added' | 'already' | 'nothing' | null> {
  return db.$transaction(async (tx) => {
    if ((await tx.recipe.count({ where: { id: recipeId } })) === 0) return null
    if ((await recipesOnList(tx)).has(recipeId)) return 'already'
    return (await addRecipes(tx, [{ recipeId, times }])) > 0 ? 'added' : 'nothing'
  }, SLOW)
}

/**
 * Sets how many times over a recipe already on the list is wanted, and returns
 * how many it then is: 0 when it is not on the list.
 *
 * What is bought stays, and counts. Going down takes from unbought lines only,
 * and going up adds only what there is not yet enough of.
 */
export async function setRecipeTimes(recipeId: string, times: number): Promise<number> {
  return db.$transaction(async (tx) => {
    const now = (await recipesOnList(tx)).get(recipeId)
    if (now === undefined) return 0

    const groups = tally(
      await tx.shoppingItemSource.findMany({
        where: { recipeId, item: { listId: LIST_ID } },
        include: { item: true },
        orderBy: { item: { sortOrder: 'desc' } },
      }),
    )
    for (const group of groups) {
      let extra = group.times - times
      for (const source of group.sources) {
        if (extra <= EPSILON) break
        if (source.item.checked) continue
        const off = Math.min(extra, source.times)
        await takeOff(tx, source, off)
        extra -= off
      }
    }
    if (times > now + EPSILON) {
      await addRecipes(tx, [{ recipeId, times }], (item) => {
        const group = groups.find(
          (other) =>
            other.ingredientId === item.ingredientId && unitsMerge(other.unit, item.unit),
        )
        return times - (group?.times ?? 0)
      })
    }
    return (await recipesOnList(tx)).get(recipeId) ?? 0
  }, SLOW)
}

/** Takes a recipe off a line some number of times, and the line too if nothing else wants it. */
async function takeOff(tx: Tx, source: Source, times: number): Promise<void> {
  const { item, recipeId } = source
  const all = times >= source.times - EPSILON
  if (all && (await tx.shoppingItemSource.count({ where: { shoppingListItemId: item.id } })) === 1) {
    await tx.shoppingListItem.delete({ where: { id: item.id } })
    return
  }
  const share = source.quantity === null ? null : (source.quantity * times) / source.times
  const left = item.quantity === null || share === null ? item.quantity : item.quantity - share
  await tx.shoppingListItem.update({
    where: { id: item.id },
    // Nothing left over means the others gave no amount, only a name.
    data: { quantity: left !== null && left < 0.001 ? null : left },
  })
  const where = { shoppingListItemId_recipeId: { shoppingListItemId: item.id, recipeId } }
  if (all) {
    await tx.shoppingItemSource.delete({ where })
    return
  }
  await tx.shoppingItemSource.update({
    where,
    data: {
      times: source.times - times,
      quantity: source.quantity === null || share === null ? null : source.quantity - share,
    },
  })
}

/** Lets planned recipes be put on the list again from their week. */
async function unlistPlanned(tx: Tx, recipeIds: string[]): Promise<void> {
  if (recipeIds.length === 0) return
  // Entries typed on the board are matched by title, as when they were added.
  const [recipes, named] = await Promise.all([
    tx.recipe.findMany({ where: { id: { in: recipeIds } }, select: { title: true } }),
    tx.planItem.findMany({
      where: { recipeId: null, listedAt: { not: null } },
      select: { id: true, name: true },
    }),
  ])
  const titles = new Set(recipes.map((recipe) => titleKey(recipe.title)))
  const typed = named.filter((item) => titles.has(titleKey(item.name)))
  await tx.planItem.updateMany({
    where: {
      OR: [{ recipeId: { in: recipeIds } }, { id: { in: typed.map((item) => item.id) } }],
    },
    data: { listedAt: null },
  })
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
      include: { item: true },
    })
    for (const source of sources) await takeOff(tx, source, source.times)
    await unlistPlanned(tx, [recipeId])
  })
}

/** How a line for quick adds is counted. Not a unit any recipe uses. */
const SERVINGS = 'serving'

/**
 * Quick adds still to come in a week that need shopping for: the generated ones,
 * those decided before generating, and every snack. Others the cook put on days
 * are left out, as before.
 */
const generatedSides = (week: Date, now: Date) => {
  const weekStart = startOfWeek(week)
  const today = calendarDay(now)
  return {
    OR: [{ auto: true }, { meal: 'snack' }, { item: { settled: true } }],
    date: {
      gte: today > weekStart ? today : weekStart,
      lt: new Date(weekStart.getTime() + 7 * 86_400_000),
    },
    item: { quickAdd: { is: { staple: false } } },
  } satisfies Prisma.PlanSlotWhereInput
}

export interface WeekSide {
  name: string
  servings: number
  /** How many of those are not on the shopping list yet. */
  fresh: number
  snack: boolean
  /** What to buy for it. */
  buy: string[]
}

/** What a week's goals need from the shop besides its recipes. Staples are left out. */
export async function listWeekSides(week: Date, now: Date, tx: Tx = db): Promise<WeekSide[]> {
  const slots = await tx.planSlot.findMany({
    where: generatedSides(week, now),
    select: {
      listedAt: true,
      meal: true,
      servings: true,
      item: { select: { name: true, quickAdd: { select: { name: true, buy: true } } } },
    },
    orderBy: { date: 'asc' },
  })
  const sides = new Map<string, WeekSide>()
  for (const { listedAt, meal, servings, item } of slots) {
    const name = item.quickAdd?.name ?? item.name
    const snack = meal === 'snack'
    const key = `${snack}:${name}`
    const side = sides.get(key) ?? {
      name, servings: 0, fresh: 0, snack, buy: buyNames(item.quickAdd ?? { name, buy: null }),
    }
    side.servings += servings
    if (listedAt === null) side.fresh += servings
    sides.set(key, side)
  }
  return [...sides.values()]
}

/** Servings of something with no recipe, on a line of its own or one already there. */
async function addServings(tx: Tx, name: string, servings: number, snack: boolean): Promise<void> {
  await ensureList(tx)
  const line = await tx.shoppingListItem.findFirst({
    where: { listId: LIST_ID, manualText: name, unit: SERVINGS, snack, checked: false },
  })
  if (line !== null) {
    await tx.shoppingListItem.update({
      where: { id: line.id },
      data: { quantity: (line.quantity ?? 0) + servings },
    })
    return
  }
  const last = await tx.shoppingListItem.aggregate({
    where: { listId: LIST_ID },
    _max: { sortOrder: true },
  })
  await tx.shoppingListItem.create({
    data: {
      listId: LIST_ID,
      manualText: name,
      quantity: servings,
      unit: SERVINGS,
      snack,
      sortOrder: (last._max.sortOrder ?? -1) + 1,
    },
  })
}

/** What a quick add takes from the shop, less what is always in the cupboard. */
async function withoutStaples(tx: Tx, names: string[]): Promise<string[]> {
  const staples = await tx.pantryStaple.findMany({
    where: { name: { in: names.map(normalizeIngredientName) } },
    select: { name: true },
  })
  const have = new Set(staples.map((staple) => staple.name))
  return names.filter((name) => !have.has(normalizeIngredientName(name)))
}

/** Puts one serving of a snack on the list. False when the quick add is gone. */
export async function addSnack(quickAddId: string): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const quickAdd = await tx.quickAdd.findUnique({ where: { id: quickAddId } })
    if (quickAdd === null || quickAdd.archivedAt !== null) return false
    // Asked for by name, so what is usually in the house goes on it too.
    for (const name of buyNames(quickAdd)) await addServings(tx, name, 1, true)
    return true
  })
}

/** A snack that is not a quick add, as typed. */
export async function addTypedSnack(name: string): Promise<void> {
  await db.$transaction(async (tx) => {
    await ensureList(tx)
    const last = await tx.shoppingListItem.aggregate({
      where: { listId: LIST_ID },
      _max: { sortOrder: true },
    })
    await tx.shoppingListItem.create({
      data: {
        listId: LIST_ID, manualText: name, snack: true, sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    })
  })
}

/** A line for each thing to buy for the week's quick adds, with the servings it is for. */
async function addSides(tx: Tx, week: Date, now: Date): Promise<void> {
  const sides = (await listWeekSides(week, now, tx)).filter((side) => side.fresh > 0)
  if (sides.length === 0) return
  for (const { buy, fresh, snack } of sides) {
    for (const name of await withoutStaples(tx, buy)) await addServings(tx, name, fresh, snack)
  }
  await tx.planSlot.updateMany({
    where: { ...generatedSides(week, now), listedAt: null },
    data: { listedAt: now },
  })
}

/**
 * Puts a week's planned recipes on the list, each once however often this is
 * asked, for the servings planned that week. A recipe already added from its own page is not added again, but only
 * while none of it is bought: anything less may be left over from another
 * week, and a doubled line is easier to spot than a missing one. The quick adds
 * generated to go with them come too, unless they are staples. Returns how many
 * recipes were new.
 */
export async function addWeekToList(week: Date, now: Date): Promise<number> {
  return db.$transaction(async (tx) => {
    const [picks, progress] = await Promise.all([listWeekRecipes(week, tx), recipeProgress(tx)])
    const fresh = picks.filter((pick) => pick.recipeId !== null && !pick.listed)
    // How much of what is on the list no planned entry accounts for yet.
    const spare = new Map(
      [...progress].flatMap(([id, { state, times }]) =>
        state === 'unbought' ? [[id, times] as const] : [],
      ),
    )
    for (const { recipeId, listed, times } of picks) {
      if (listed && recipeId !== null) spare.set(recipeId, (spare.get(recipeId) ?? 0) - times)
    }

    const adding: { recipeId: string; times: number }[] = []
    for (const { recipeId, times } of fresh) {
      if (recipeId === null) continue
      // That one is this one. Planned for more than is listed adds the rest.
      const left = Math.max(0, spare.get(recipeId) ?? 0)
      spare.set(recipeId, left - times)
      if (times - left > EPSILON) adding.push({ recipeId, times: times - left })
    }
    if (adding.length > 0) await addRecipes(tx, adding)
    await tx.planItem.updateMany({
      where: { id: { in: fresh.map((pick) => pick.itemId) } },
      data: { listedAt: now },
    })
    await addSides(tx, week, now)
    return adding.length
  }, SLOW)
}

/**
 * The other way round: puts recipes from the list in a week's pool, and returns
 * how many entries that made. A recipe on the list twice is planned twice, one on
 * it one and a half times is one entry with servings to match, and what the
 * week already has counts, so asking again adds nothing. They are
 * marked as listed, so the week does not ask for their ingredients again.
 */
export async function planListRecipes(week: Date, recipeIds: string[], now: Date): Promise<number> {
  return db.$transaction(async (tx) => {
    const [recipes, picks, onList] = await Promise.all([
      tx.recipe.findMany({
        where: { id: { in: recipeIds } },
        select: { id: true, title: true, servings: true },
      }),
      listWeekRecipes(week, tx),
      recipesOnList(tx),
    ])
    const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]))
    let added = 0
    // In the order asked for, which is the order the pool then shows.
    for (const id of new Set(recipeIds)) {
      const recipe = byId.get(id)
      if (recipe === undefined) continue
      const times = onList.get(id) ?? 1
      const there = picks.filter((pick) => pick.recipeId === id)
      const sum = (all: typeof there) => all.reduce((total, pick) => total + pick.times, 0)
      // Planned for more than is listed: the rest still needs shopping for.
      let left = times - sum(there.filter((pick) => pick.listed))
      const covered = there.filter((pick) => {
        if (pick.listed || pick.times > left + EPSILON) return false
        left -= pick.times
        return true
      })
      await tx.planItem.updateMany({
        where: { id: { in: covered.map((pick) => pick.itemId) } },
        data: { listedAt: now },
      })
      const missing = times - sum(there)
      // Short by less than a whole one is the same dish made bigger, not another.
      if (missing < EPSILON || (there.length > 0 && missing < 1 - EPSILON)) continue
      const entries = Math.max(1, Math.floor(missing + EPSILON))
      const servings =
        recipe.servings === null
          ? null
          : Math.max(1, Math.round((recipe.servings * missing) / entries))
      for (let count = 0; count < entries; count += 1) {
        await tx.planItem.create({
          data: {
            weekStart: startOfWeek(week),
            name: recipe.title,
            kind: 'recipe',
            source: 'mangia',
            recipeId: id,
            servings,
            listedAt: now,
          },
        })
        added += 1
      }
    }
    return added
  }, SLOW)
}

/**
 * Sale prices running today, by ingredient, and by product name for lines added
 * straight from the flyer. Null with no flyer, or an old one.
 */
export async function listCurrentSales(now: Date) {
  const today = calendarDay(now)
  const flyer = await getFlyerForWeek(startOfWeek(today), today)
  if (!flyer || flyer.status === 'expired' || flyer.startsOn > today) return null
  return {
    endsOn: flyer.endsOn,
    sales: (await listSales(flyer)).sales,
    products: new Map(flyer.items.map((item) => [normalizeIngredientName(item.name), item])),
    /** The best price on something that is no ingredient, such as a snack. */
    find: productFinder(flyer.items),
  }
}

/** False when the line is gone, such as cleared from another phone. */
export async function toggleItemChecked(itemId: string, checked: boolean): Promise<boolean> {
  const { count } = await db.shoppingListItem.updateMany({
    where: { id: itemId },
    data: { checked },
  })
  return count > 0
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
 * Empties the list, bought or not. Planned recipes still being shopped for can be
 * put back from their week, as when they are taken off one at a time.
 */
export async function clearList(): Promise<number> {
  return db.$transaction(async (tx) => {
    await unlistPlanned(tx, [...(await recipesOnList(tx)).keys()])
    const unbought = await tx.shoppingListItem.findMany({
      where: { listId: LIST_ID, checked: false, unit: SERVINGS, manualText: { not: null } },
      select: { manualText: true },
    })
    const names = new Set(unbought.map((line) => line.manualText))
    const quickAdds = await tx.quickAdd.findMany({ select: { id: true, name: true, buy: true } })
    const wanted = quickAdds.filter((quickAdd) => buyNames(quickAdd).some((name) => names.has(name)))
    await tx.planSlot.updateMany({
      where: {
        listedAt: { not: null },
        item: { quickAddId: { in: wanted.map((quickAdd) => quickAdd.id) } },
      },
      data: { listedAt: null },
    })
    const { count } = await tx.shoppingListItem.deleteMany({ where: { listId: LIST_ID } })
    return count
  }, SLOW)
}

/**
 * Moves a line to just after another, or first when `afterId` is null. With an
 * `aisle` it is placed in that section of the aisle view, which is remembered
 * for whatever the line is called. False when either line is gone.
 */
export async function moveItem(
  itemId: string,
  afterId: string | null,
  aisle: string | null,
): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const [items, placed] = await Promise.all([
      tx.shoppingListItem.findMany({
        where: { listId: LIST_ID },
        include: { ingredient: true },
        orderBy: { sortOrder: 'asc' },
      }),
      listPlacements(tx),
    ])
    const lines = items.map((item) => ({
      id: item.id,
      name: item.ingredient?.name ?? item.manualText ?? '',
      category: aisleOf(item, placed),
      aisleOrder: item.aisleOrder,
      sortOrder: item.sortOrder,
    }))
    const line = lines.find((row) => row.id === itemId)
    if (!line || (afterId !== null && !lines.some((row) => row.id === afterId))) return false

    if (aisle !== null && aisle !== (line.category ?? UNPLACED)) {
      const name = normalizeIngredientName(line.name)
      await tx.aislePlacement.upsert({ where: { name }, create: { name, aisle }, update: { aisle } })
    }
    const before = new Map(lines.map((row) => [row.id, row]))
    for (const [index, row] of moveLine(lines, itemId, afterId, aisle).entries()) {
      const was = before.get(row.id)!
      const sortOrder = aisle === null ? index : was.sortOrder
      if (was.sortOrder === sortOrder && was.aisleOrder === row.aisleOrder) continue
      await tx.shoppingListItem.update({
        where: { id: row.id },
        data: { sortOrder, aisleOrder: row.aisleOrder },
      })
    }
    return true
  }, SLOW)
}

/** Sections things were moved to by hand, by normalized name. */
export async function listPlacements(tx: Tx = db): Promise<Map<string, string>> {
  const rows = await tx.aislePlacement.findMany()
  return new Map(rows.map((row) => [row.name, row.aisle]))
}

/**
 * Where a line is found in the store: where it was last moved to by hand, or
 * else a guess. Read from its name each time rather than
 * from the ingredient's saved category, which was guessed once when it was
 * created, and so that typed lines are placed too.
 */
export function aisleOf(
  item: {
    manualText: string | null
    ingredient: { name: string; category: string | null } | null
  },
  placed: Map<string, string>,
): string | null {
  const name = normalizeIngredientName(item.ingredient?.name ?? item.manualText ?? '')
  return placed.get(name) ?? categorize(name) ?? item.ingredient?.category ?? null
}
