import Link from 'next/link'
import { PageTabs } from '@/components/PageTabs'
import { RecipeCard } from '@/components/RecipeCard'
import { PageTitle, button, field, label } from '@/components/ui'
import { recipesUsing, suggestLeftovers } from '@/lib/db/leftovers'
import { matchByIngredients } from '@/lib/db/search'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

/** Below this much of a recipe, it is a shopping trip rather than dinner. */
const MIN_COVERAGE = 0.5

interface Answer {
  id: string
  title: string
  subtitle: string
  footnote: string
  coverage?: number
}

/**
 * One thing typed is something to use up, so every recipe with it counts and
 * the one asking least else comes first. Several are what is in the kitchen, so
 * recipes rank on how much of them that covers.
 */
async function answer(names: string[]): Promise<Answer[]> {
  if (names.length === 0) return []
  if (names.length === 1) {
    return (await recipesUsing(names[0])).map(({ recipeId, title, otherIngredients: others }) => ({
      id: recipeId,
      title,
      subtitle: `${others.length} more ${others.length === 1 ? 'ingredient' : 'ingredients'}`,
      footnote: others.length === 0 ? 'Nothing else needed' : `Also needs: ${others.join(', ')}`,
    }))
  }
  return (await matchByIngredients(names, { minCoverage: MIN_COVERAGE })).map((match) => ({
    id: match.recipeId,
    title: match.title,
    subtitle: `${match.haveCount} of ${match.totalCount} ingredients`,
    footnote:
      match.missing.length === 0 ? 'You have everything' : `Missing: ${match.missing.join(', ')}`,
    coverage: match.coverage,
  }))
}

export default async function PantryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>
}) {
  const { q = '' } = await searchParams
  const names = q.split(/[\n,]/).map((name) => name.trim()).filter(Boolean)
  const [answers, suggestions] = await Promise.all([
    answer(names),
    names.length === 0 ? suggestLeftovers(12) : [],
  ])

  return (
    <>
      <PageTabs group="Recipes" current="/pantry" />
      <PageTitle lede="List what's in the kitchen to see which recipes it covers, or name one thing that needs using up.">
        What can I make?
      </PageTitle>

      {/* A GET form, so the answer is still there after a look at a recipe. */}
      <form action="/pantry" className="max-w-2xl">
        <label className="block">
          <span className={label}>What do you have?</span>
          <textarea
            key={q}
            name="q"
            aria-label="Ingredients on hand"
            rows={2}
            required
            placeholder="eggs, parmesan, bacon, spaghetti"
            className={cn(field, 'mt-2')}
            defaultValue={q}
          />
        </label>
        <p className="mt-2 text-[13px] text-(--color-ink-2)">
          Your{' '}
          <Link href="/staples" className="underline underline-offset-2 hover:text-(--color-accent)">
            staples
          </Link>{' '}
          are taken as read, so there is no need to list them.
        </p>
        <button type="submit" className={cn(button({ size: 'lg' }), 'mt-4')}>
          Find recipes
        </button>
      </form>

      {names.length > 0 && answers.length === 0 && (
        <p className="mt-6 text-(--color-ink-2)">
          {names.length === 1
            ? 'No recipe calls for that.'
            : 'Nothing comes close with those ingredients.'}
        </p>
      )}

      {answers.length > 0 && (
        <ul aria-label="Recipes you can make" className="mt-8 card-grid">
          {answers.map((recipe) => (
            <li key={recipe.id}>
              <RecipeCard {...recipe} prepMinutes={null} cookMinutes={null} />
            </li>
          ))}
        </ul>
      )}

      {suggestions.length > 0 && (
        <section aria-labelledby="often" className="mt-10">
          <h2 id="often" className="font-serif text-lg font-bold">
            Things you cook with often
          </h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {suggestions.map(({ name, recipeCount }) => (
              <li key={name}>
                <Link
                  href={`/pantry?q=${encodeURIComponent(name)}`}
                  className={button({ variant: 'secondary', size: 'sm' })}
                >
                  {name}
                  <span className="text-(--color-ink-2)">{recipeCount}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
