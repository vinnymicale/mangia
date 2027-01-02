import Link from 'next/link'
import { BackLink, PageTitle, card } from '@/components/ui'
import LoadFlyer from '@/app/list/flyer/LoadFlyer'
import { flyerUrl, getChosenStore } from '@/lib/config'
import { listMembers } from '@/lib/db/household'
import { listDishes, listPreplan, usualMeals } from '@/lib/db/preplan'
import { listQuickAdds } from '@/lib/db/quickAdds'
import { listWeekRecipes } from '@/lib/db/plan'
import { listWeekSides } from '@/lib/db/shoppingList'
import { replaceableItems } from '@/lib/db/weekDays'
import { getShopSuggestions, type ShopRecipe, type ShopSuggestions } from '@/lib/db/suggest'
import { formatFlyerDates } from '@/lib/flyer/flyer-shared'
import { mealIsOver } from '@/lib/plan/autofill'
import { cellKey, COOKED } from '@/lib/plan/meals'
import { calendarDay, daysOfWeek, isoDay, parseIsoDay, startOfWeek, weekLabel } from '@/lib/plan/dates'
import { cn, formatMinutes } from '@/lib/utils'
import StoreBar from '../StoreBar'
import AddRecipe from './AddRecipe'
import GenerateWeek from './GenerateWeek'
import GoalSwitch from './GoalSwitch'
import RecipeBrowser, { type BrowseRecipe } from './RecipeBrowser'
import SwapRecipe from './SwapRecipe'
import YourWeek from './YourWeek'
import { parseSwaps } from './swaps'

export const dynamic = 'force-dynamic'

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** With goals to meet, the rest of the macros matter too. */
function factsOf(recipe: ShopRecipe, goals: boolean): string {
  return [
    recipe.minutes > 0 ? formatMinutes(recipe.minutes) : null,
    recipe.kcal === null ? null : `${Math.round(recipe.kcal)} kcal`,
    recipe.protein === null ? null : `${Math.round(recipe.protein)} g protein`,
    ...(goals
      ? (['carbs', 'fat', 'fiber'] as const).map((key) =>
          recipe[key] === null ? null : `${Math.round(recipe[key])} g ${key}`,
        )
      : []),
  ]
    .filter((fact) => fact !== null)
    .join(' · ')
}

function flyerWarning(flyer: NonNullable<ShopSuggestions['flyer']>): string | null {
  if (flyer.status === 'expired') {
    return 'This flyer has expired, so its prices are not used below. Load the current one.'
  }
  if (flyer.status === 'ends-before-week') {
    return `These prices end ${DAY.format(flyer.endsOn)}, before this week starts. Shop by then, or load the next flyer when it is out.`
  }
  return null
}

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; swap?: string | string[] }>
}) {
  const now = new Date()
  const params = await searchParams
  // The week lives in the URL, so a typo falls back to this week.
  const weekStart = startOfWeek(parseIsoDay(params.week ?? '') ?? now)
  // So do the swaps, to survive a look at a recipe and back.
  const swaps = parseSwaps(params.swap)
  const week = isoDay(weekStart)
  const weekAway = (weeks: number) => isoDay(new Date(weekStart.getTime() + weeks * 7 * 86_400_000))

  const [picks, shop, replaceable, sides, preplan, dishes, usual, members, quickAdds, store] = await Promise.all([
    listWeekRecipes(weekStart),
    getShopSuggestions(weekStart, now, swaps),
    replaceableItems(weekStart, now),
    listWeekSides(weekStart, now),
    listPreplan(weekStart, now),
    listDishes(weekStart, now),
    usualMeals(),
    listMembers(),
    listQuickAdds(),
    getChosenStore(),
  ])
  const pickedIds = new Set(picks.map((pick) => pick.recipeId))
  const library: BrowseRecipe[] = shop.library.map((recipe) => ({
    id: recipe.id,
    title: recipe.title,
    servings: recipe.servings,
    facts: factsOf(recipe, shop.goals),
    tags: recipe.tags,
    ingredients: recipe.ingredients,
    picked: pickedIds.has(recipe.id),
  }))
  const today = calendarDay(now)
  const days = daysOfWeek(weekStart)
  const warning = shop.flyer && flyerWarning(shop.flyer)
  const heading = 'mb-3 text-xl font-bold'

  return (
    <div>
      <BackLink href="/list">List</BackLink>
      <PageTitle count={weekLabel(weekStart, now) ?? undefined}>Shop for the week of {DAY.format(weekStart)}</PageTitle>
      <nav aria-label="Week" className="-mt-4 mb-8 flex gap-5 text-[13px] font-medium">
        <Link className="underline underline-offset-2" href={`/list/shop?week=${weekAway(-1)}`}>
          Previous week
        </Link>
        <Link className="underline underline-offset-2" href={`/list/shop?week=${weekAway(1)}`}>
          Next week
        </Link>
      </nav>

      <StoreBar store={store} />

      <div className="flex flex-col gap-8 lg:flex-row lg:gap-10">
        <div className="min-w-0 flex-1 space-y-10">
          <div className="grid gap-8 md:grid-cols-2">
            <section>
              <h2 className={heading}>Generate meals</h2>
              <p className="text-sm text-(--color-ink-2)">
                Tick the meals that need a recipe, around whatever is already planned.
              </p>
              <GenerateWeek
                week={week}
                replaceable={replaceable.length}
                started={picks.length > 0}
                preplan={preplan}
                people={members.map(({ id, name, sortOrder, color }) => ({ id, name, sortOrder, color }))}
                options={[
                  ...quickAdds.map(({ id, name, autoMeals }) => ({
                    kind: 'quick' as const, id, name, meals: autoMeals,
                  })),
                  ...shop.library.map(({ id, title }) => ({
                    kind: 'recipe' as const, id, name: title, meals: [],
                  })),
                ]}
                firstDay={days.filter((date) => date < today).length}
                dishes={dishes}
                usual={usual}
                over={COOKED.flatMap((meal) =>
                  days.flatMap((date, day) =>
                    mealIsOver(date, meal, today, now.getHours()) ? [cellKey({ day, meal })] : [],
                  ),
                )}
              />
            </section>

            <section>
              <h2 className={heading}>Flyer</h2>
              {shop.flyer ? (
                <p className="text-sm">
                  <Link className="font-medium underline underline-offset-2" href="/list/flyer">
                    {store.name}
                  </Link>
                  , {formatFlyerDates(shop.flyer)}
                </p>
              ) : (
                <p className="text-sm text-(--color-ink-2)">
                  {store.ready
                    ? `No ${store.name} flyer loaded for this ${store.location ? 'location' : 'store'}.`
                    : 'Choose a location above to load its flyer.'}{' '}
                  Suggestions go by what you have not had lately.
                </p>
              )}
              {warning && <p className="mt-1.5 text-[13px] text-(--color-alert)">{warning}</p>}
              {shop.openQuestions > 0 && (
                <p className="mt-1.5 text-[13px]">
                  <Link className="underline underline-offset-2" href="/list/flyer?show=matches#possible-matches">
                    {shop.openQuestions} possible {shop.openQuestions === 1 ? 'match' : 'matches'} to
                    check
                  </Link>
                </p>
              )}
              {store.ready && (
                <div className="mt-3">
                  <LoadFlyer
                    key={store.id + store.locationKey}
                    url={store.id === 'market-basket' ? flyerUrl() : null}
                  />
                </div>
              )}
            </section>
          </div>

          <section aria-labelledby="suggested">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <h2 className="text-xl font-bold" id="suggested">
                Suggested
              </h2>
              {shop.goalsSet && <GoalSwitch on={shop.goals} />}
            </div>
            {shop.suggestions.length === 0 ? (
              <p className="text-sm text-(--color-ink-2)">
                {shop.library.length === 0
                  ? 'You have no recipes yet. Add some, and they will be suggested here.'
                  : shop.hidden.length > 0
                    ? 'Nothing left to suggest. Your diet settings hide the rest, but you can still choose from all recipes below.'
                    : 'Nothing left to suggest. Every recipe you have is already in this week.'}
              </p>
            ) : (
              <ul className="card-grid">
                {shop.suggestions.map((recipe) => (
                  <li key={recipe.slot} className={cn(card, 'flex flex-col gap-2 p-5')}>
                    <h3 className="font-serif text-[17px] leading-tight font-bold italic">
                      <Link className="hover:text-(--color-accent)" href={`/recipes/${recipe.id}`}>
                        {recipe.title}
                      </Link>
                    </h3>
                    <p className="tnum text-[12px] text-(--color-ink-2)">{factsOf(recipe, shop.goals)}</p>
                    <ul className="flex-1 space-y-0.5 text-[13px]">
                      {recipe.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                    <div className="flex flex-wrap items-center gap-2">
                      <AddRecipe week={week} recipe={recipe} />
                      {recipe.alternatives.length > 0 && (
                        <SwapRecipe
                          week={week}
                          swaps={swaps}
                          recipe={{ id: recipe.id, title: recipe.title }}
                          alternatives={recipe.alternatives.map((item) => ({
                            product: item.product,
                            ingredient: item.ingredient,
                            sale: item.sale,
                            recipes: item.recipes.map((other) => ({
                              id: other.id,
                              title: other.title,
                              facts: factsOf(other, shop.goals),
                            })),
                          }))}
                        />
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {shop.hidden.length > 0 && (
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer text-(--color-ink-2)">
                  Hidden because of diet ({shop.hidden.length})
                </summary>
                <ul className="mt-2 space-y-1">
                  {shop.hidden.map((recipe) => (
                    <li key={recipe.id}>
                      <Link className="hover:text-(--color-accent)" href={`/recipes/${recipe.id}`}>
                        {recipe.title}
                      </Link>
                      <span className="text-(--color-ink-2)">: {recipe.reason}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>

          <section aria-labelledby="all-recipes">
            <h2 className={heading} id="all-recipes">
              All recipes
            </h2>
            <RecipeBrowser week={week} recipes={library} />
          </section>
        </div>

        <YourWeek
          week={week}
          picks={picks}
          sides={sides}
          options={shop.suggestions.map((recipe) => ({
            id: recipe.id,
            title: recipe.title,
            facts: factsOf(recipe, shop.goals),
          }))}
          library={library}
        />
      </div>
    </div>
  )
}
