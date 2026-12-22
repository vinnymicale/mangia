import Link from 'next/link'
import { BackLink, PageTitle, card } from '@/components/ui'
import LoadFlyer from '@/app/flyer/LoadFlyer'
import { flyerUrl, resolveConfig } from '@/lib/config'
import { getWeekTarget, listWeekRecipes } from '@/lib/db/plan'
import { getWeekListId } from '@/lib/db/shoppingList'
import { getShopSuggestions, type ShopRecipe, type ShopSuggestions } from '@/lib/db/suggest'
import { formatFlyerDates } from '@/lib/flyer/flyer-shared'
import { isoDay, parseIsoDay, startOfWeek, weekLabel } from '@/lib/plan/dates'
import { cn, formatMinutes } from '@/lib/utils'
import AddRecipe from './AddRecipe'
import RecipeBrowser from './RecipeBrowser'
import TargetStepper from './TargetStepper'
import YourWeek from './YourWeek'

export const dynamic = 'force-dynamic'

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function factsOf(recipe: ShopRecipe): string {
  return [
    recipe.minutes > 0 ? formatMinutes(recipe.minutes) : null,
    recipe.kcal === null ? null : `${Math.round(recipe.kcal)} kcal`,
    recipe.protein === null ? null : `${Math.round(recipe.protein)} g protein`,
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
  searchParams: Promise<{ week?: string }>
}) {
  const now = new Date()
  // The week lives in the URL, so a typo falls back to this week.
  const weekStart = startOfWeek(parseIsoDay((await searchParams).week ?? '') ?? now)
  const week = isoDay(weekStart)

  const [config, ownTarget, picks, listId, shop] = await Promise.all([
    resolveConfig(),
    getWeekTarget(weekStart),
    listWeekRecipes(weekStart),
    getWeekListId(weekStart),
    getShopSuggestions(weekStart, now),
  ])
  const pickedIds = new Set(picks.map((pick) => pick.recipeId))
  const warning = shop.flyer && flyerWarning(shop.flyer)
  const heading = 'mb-3 text-xl font-bold'

  return (
    <div>
      <BackLink href="/plan">Plan</BackLink>
      <PageTitle count={weekLabel(weekStart, now) ?? undefined}>Shop for the week of {DAY.format(weekStart)}</PageTitle>

      <div className="flex flex-col gap-8 lg:flex-row lg:gap-10">
        <div className="min-w-0 flex-1 space-y-10">
          <div className="grid gap-8 md:grid-cols-2">
            <section>
              <h2 className={heading}>How many recipes?</h2>
              <TargetStepper key={week} week={week} target={ownTarget ?? config.plan.recipesPerWeek} />
              <p className="mt-2 text-[13px] text-(--color-ink-2)">
                For this week only. The usual number is in{' '}
                <Link className="underline underline-offset-2" href="/settings">
                  Settings
                </Link>
                .
              </p>
            </section>

            <section>
              <h2 className={heading}>Flyer</h2>
              {shop.flyer ? (
                <p className="text-sm">
                  <Link className="font-medium underline underline-offset-2" href="/flyer">
                    Market Basket
                  </Link>
                  , {formatFlyerDates(shop.flyer)}
                </p>
              ) : (
                <p className="text-sm text-(--color-ink-2)">
                  No flyer loaded. Suggestions go by what you have not had lately.
                </p>
              )}
              {warning && <p className="mt-1.5 text-[13px] text-(--color-alert)">{warning}</p>}
              {shop.openQuestions > 0 && (
                <p className="mt-1.5 text-[13px]">
                  <Link className="underline underline-offset-2" href="/flyer">
                    {shop.openQuestions} possible {shop.openQuestions === 1 ? 'match' : 'matches'} to
                    check
                  </Link>
                </p>
              )}
              <div className="mt-3">
                <LoadFlyer url={flyerUrl()} />
              </div>
            </section>
          </div>

          <section aria-labelledby="suggested">
            <h2 className={heading} id="suggested">
              Suggested
            </h2>
            {shop.suggestions.length === 0 ? (
              <p className="text-sm text-(--color-ink-2)">
                Nothing left to suggest. Check the diet settings, or choose from all recipes below.
              </p>
            ) : (
              <ul className="card-grid">
                {shop.suggestions.map((recipe) => (
                  <li key={recipe.id} className={cn(card, 'flex flex-col gap-2 p-5')}>
                    <h3 className="font-serif text-[17px] leading-tight font-bold italic">
                      <Link className="hover:text-(--color-accent)" href={`/recipes/${recipe.id}`}>
                        {recipe.title}
                      </Link>
                    </h3>
                    <p className="tnum text-[12px] text-(--color-ink-2)">{factsOf(recipe)}</p>
                    <ul className="flex-1 space-y-0.5 text-[13px]">
                      {recipe.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                    <AddRecipe week={week} recipe={recipe} />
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
            <RecipeBrowser
              week={week}
              recipes={shop.library.map((recipe) => ({
                id: recipe.id,
                title: recipe.title,
                servings: recipe.servings,
                facts: factsOf(recipe),
                tags: recipe.tags,
                ingredients: recipe.ingredients,
                picked: pickedIds.has(recipe.id),
              }))}
            />
          </section>
        </div>

        <YourWeek week={week} listId={listId} target={ownTarget ?? config.plan.recipesPerWeek} picks={picks} />
      </div>
    </div>
  )
}
