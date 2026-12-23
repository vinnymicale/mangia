import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChefHat, Pencil, Printer } from 'lucide-react'
import { getRecipe } from '@/lib/db/recipes'
import { listCookLog } from '@/lib/db/cookLog'
import { recipesOnList } from '@/lib/db/shoppingList'
import { hasRecipePhoto } from '@/lib/db/photos'
import { BackLink, button, card } from '@/components/ui'
import { AddToList } from '@/components/AddToList'
import { DeleteButton } from '@/components/DeleteButton'
import { FavoriteButton } from '@/components/FavoriteButton'
import { ServingsControl } from '@/components/ServingsControl'
import { CookHistory } from '@/components/CookHistory'
import { NutritionDialog } from '@/components/nutrition/NutritionDialog'
import { resolveConfig } from '@/lib/config'
import { formatNutrientValue } from '@/lib/nutrition/format'
import { getRecipeNutrition } from '@/lib/nutrition/resolve'
import { readScale, scaleQuantity, servingsQuery } from '@/lib/scale'
import {
  cn,
  formatMinutes,
  formatQuantity,
  safeExternalUrl,
  toParagraphs,
  toSteps,
} from '@/lib/utils'

export const dynamic = 'force-dynamic'

/**
 * One entry in the prep/cook/serves panel beside the title. The value is set
 * large in the display face so the three numbers read as a glanceable
 * summary rather than as a definition list.
 */
function Stat({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-(--color-border) px-4 py-3 first:border-t-0 xl:border-t-0 xl:border-l xl:px-6 xl:first:border-l-0">
      <dt className="eyebrow">{term}</dt>
      <dd className="tnum mt-1 font-serif text-3xl font-extrabold">{children}</dd>
    </div>
  )
}

export default async function RecipePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ servings?: string | string[] }>
}) {
  const { id } = await params
  const recipe = await getRecipe(id)
  if (recipe === null) notFound()
  const scale = readScale(recipe.servings, (await searchParams).servings)
  const scaled = scale.factor !== 1

  const cookLog = await listCookLog(recipe.id)
  // Only whether one exists: the bytes are served by their own route, so the
  // page never carries a photo through the HTML.
  const photo = await hasRecipePhoto(recipe.id)
  // From stored data only; anything never looked up is fetched by the panel
  // after the page has rendered, so a slow USDA never holds up the recipe.
  const nutrition = (await getRecipeNutrition(recipe.id))!
  const aiConfigured = Boolean((await resolveConfig()).llm.apiKey)

  const quantities = recipe.ingredients.map((row) =>
    [formatQuantity(scaleQuantity(row.quantity, scale.factor)), row.unit].filter(Boolean).join(' '),
  )
  // The quantity column is as wide as the longest measure, so "2 tablespoon"
  // stays on one line and the names still start at one edge. The rows are
  // separate grids (they flow through CSS columns), so the width is shared
  // through a custom property rather than a common grid track.
  const quantityWidth = Math.max(0, ...quantities.map((quantity) => quantity.length))

  return (
    <article>
      <BackLink href="/">Recipes</BackLink>
      <header className="border-b border-(--color-border) pb-8 sm:pb-9">
        {/* Title and stats share the width: the panel gives the numbers a home
            on the right rather than leaving that half of the header empty. */}
        <div className="gap-11 lg:grid lg:grid-cols-[minmax(0,1fr)_11.25rem] xl:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
          <div>
            {/* Above the title, as in the mockup: the tags set the expectation
                for what kind of dish this is before the name is read. */}
            {recipe.tags.length > 0 && (
              <ul className="mb-3.5 flex flex-wrap gap-1.5">
                {recipe.tags.map((link) => (
                  <li
                    key={link.tag.id}
                    className="rounded-[5px] bg-(--color-accent-soft) px-2.5 py-1 text-[11px] font-semibold tracking-[0.05em] uppercase text-(--color-accent)"
                  >
                    {link.tag.name}
                  </li>
                ))}
              </ul>
            )}
            <h1 className="text-4xl leading-[0.98] font-extrabold tracking-[-0.035em] text-balance italic sm:text-[52px]">
              {recipe.title}
            </h1>
            {recipe.description && (
              <p className="mt-4 max-w-[56ch] text-base leading-[1.65] text-(--color-ink-2)">
                {recipe.description}
              </p>
            )}

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                href={`/recipes/${recipe.id}/cook${servingsQuery(scale)}`}
                className={button({ size: 'lg' })}
              >
                <ChefHat className="size-4" aria-hidden />
                Cook this
              </Link>
              <AddToList
                recipe={{ id: recipe.id, title: recipe.title }}
                onList={(await recipesOnList()).get(recipe.id) ?? 0}
                want={scaled ? scale.factor : undefined}
              />
              <FavoriteButton
                recipe={{ id: recipe.id, title: recipe.title }}
                favorite={recipe.favorite}
              />
              <Link
                href={`/recipes/${recipe.id}/edit`}
                className={button({ variant: 'secondary', size: 'lg' })}
              >
                <Pencil className="size-4" aria-hidden />
                Edit
              </Link>
              <Link
                href={`/recipes/${recipe.id}/print${servingsQuery(scale)}`}
                className={button({ variant: 'ghost', size: 'lg' })}
              >
                <Printer className="size-4" aria-hidden />
                Print
              </Link>
              <NutritionDialog
                recipeId={recipe.id}
                initial={nutrition}
                aiConfigured={aiConfigured}
              />
              {safeExternalUrl(recipe.sourceUrl) && (
                <a
                  href={safeExternalUrl(recipe.sourceUrl)!}
                  rel="noreferrer noopener"
                  className={button({ variant: 'ghost', size: 'lg' })}
                >
                  Source
                </a>
              )}
              <DeleteButton
                endpoint={`/api/recipes/${recipe.id}`}
                redirectTo="/"
                label="Delete"
                confirmLabel="Delete recipe"
                size="lg"
              />
            </div>
          </div>

          <dl className={cn(card, 'mt-8 overflow-hidden lg:mt-0 xl:flex')}>
            <Stat term="Prep">{formatMinutes(recipe.prepMinutes)}</Stat>
            <Stat term="Cook">{formatMinutes(recipe.cookMinutes)}</Stat>
            <Stat term={recipe.servings === null ? 'Batches' : 'Serves'}>
              <ServingsControl
                scale={scale}
                unit={recipe.servings === null ? 'batches' : 'servings'}
              />
            </Stat>
            {nutrition.totals.kcal !== null && (
              <Stat term={nutrition.basis === 'serving' ? 'Calories' : 'Calories, one batch'}>
                ≈ {formatNutrientValue('kcal', nutrition.totals.kcal)}
                <span className="ml-1 font-sans text-sm font-semibold text-(--color-ink-2)">kcal</span>
              </Stat>
            )}
          </dl>
        </div>
      </header>

      {/* The whole list comes before the method, so everything can be
          gathered before the first step is read. On a tablet it runs in two
          columns, reading down then across in the recipe's own order; from xl
          it moves beside the method and stays in view while the steps scroll. */}
      <div className="xl:grid xl:grid-cols-[clamp(20rem,26vw,34rem)_minmax(0,1fr)] xl:items-start xl:gap-14">
      <section
        aria-labelledby="ingredients-heading"
        className="mt-10 xl:sticky xl:top-(--nav-h) xl:mt-4 xl:max-h-[calc(100dvh-var(--nav-h))] xl:overflow-y-auto xl:py-6"
      >
        <h2 id="ingredients-heading" className="eyebrow">
          Ingredients
        </h2>
        {/* Quantity and name are columns, not a sentence: the aligned
            measures let a cook check off the mise en place down one edge. */}
        <ul
          style={{ '--quantity-width': `${quantityWidth}ch` } as React.CSSProperties}
          className="mt-3 border-t border-(--color-border) sm:columns-2 sm:gap-x-12 xl:columns-1"
        >
          {recipe.ingredients.map((row, index) => (
            <li
              key={row.id}
              className="grid break-inside-avoid grid-cols-[max(4.875rem,var(--quantity-width))_1fr] gap-3 border-b border-(--color-border) py-2.5"
            >
              <span className="tnum text-right text-[13.5px] font-semibold whitespace-nowrap text-(--color-accent)">
                {quantities[index]}
              </span>
              <span className="text-sm">
                {row.ingredient.name}
                {row.note && (
                  <span className="block text-xs text-(--color-ink-2) italic">
                    {row.note}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* Notes and history follow the method, or sit beside it once a third
          column fits. */}
      <div className="mt-12 xl:mt-10 min-[100rem]:grid min-[100rem]:grid-cols-[minmax(0,50rem)_minmax(20rem,1fr)] min-[100rem]:items-start min-[100rem]:gap-14">
      <section>
        <h2 className="eyebrow">Instructions</h2>
        {scaled && (
          <p className="mt-3 text-sm text-(--color-ink-2)">
            Amounts and times in the steps are as written, for {scale.base}{' '}
            {recipe.servings === null ? 'batch' : scale.base === 1 ? 'serving' : 'servings'}.
          </p>
        )}
        {/* Numbered because the steps genuinely are a sequence -- and a
            cook glancing back mid-recipe needs to find their place again. */}
        <ol className="mt-5 max-w-[46rem] space-y-7">
          {toSteps(recipe.instructions).map((step, index) => (
            <li key={index} className="grid grid-cols-[2.375rem_1fr] gap-4.5">
              <span
                aria-hidden
                className="tnum flex size-[38px] items-center justify-center rounded-full border-[1.5px] border-(--color-border-hi) text-[13px] font-bold text-(--color-ink-2)"
              >
                {index + 1}
              </span>
              <span className="text-base leading-[1.72]">{step}</span>
            </li>
          ))}
        </ol>
      </section>

      <div className="mt-12 min-[100rem]:mt-0">

        {/* The cook's own record, kept below the method: it is read after
            the recipe is already familiar, and it is what carries over from
            the last time this was made. Blank lines start new paragraphs so
            notes accumulated across several cooks stay legible. */}
        {recipe.notes && (
          <div className="mb-9 border-t border-(--color-border) pt-8 min-[100rem]:border-t-0 min-[100rem]:pt-0">
            <h2 className="eyebrow">Notes</h2>
            <div className="mt-4 max-w-prose space-y-3.5">
              {toParagraphs(recipe.notes).map((note, index) => (
                <p key={index} className="text-base leading-[1.72] text-(--color-ink-2)">
                  {note}
                </p>
              ))}
            </div>
          </div>
        )}
        {/* The card this was read from, for the handwriting, the splashes,
            and whatever the parse could not make out. Collapsed because the
            typed recipe above is the one being cooked from, and hidden in
            print for the same reason. */}
        {photo && (
          <details className="mb-9 border-t border-(--color-border) pt-8 print:hidden min-[100rem]:border-t-0 min-[100rem]:pt-0">
            <summary className="eyebrow cursor-pointer">Original photo</summary>
            {/* eslint-disable-next-line @next/next/no-img-element -- served
                from a route that streams bytes out of the database. */}
            <img
              src={`/api/recipes/${recipe.id}/photo`}
              alt={`The photo ${recipe.title} was read from`}
              className="mt-4 max-h-[36rem] rounded-lg border border-(--color-border)"
            />
          </details>
        )}
        {/* Below the method and the notes: history is what the cook consults
            after deciding to make this again, not while reading it. */}
        <CookHistory
          recipeId={recipe.id}
          initialEntries={cookLog.map((entry) => ({
            id: entry.id,
            cookedAt: entry.cookedAt.toISOString(),
            note: entry.note,
          }))}
        />
      </div>
      </div>
      </div>
    </article>
  )
}
