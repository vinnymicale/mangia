import Link from 'next/link'
import { db } from '@/lib/db/client'
import { listRecipes, type RecipeSort } from '@/lib/db/recipes'
import { recipesOnList } from '@/lib/db/shoppingList'
import { plannedTonight } from '@/lib/db/plan'
import { BrowseControls } from '@/components/BrowseControls'
import { PageTabs } from '@/components/PageTabs'
import { RecipeCard } from '@/components/RecipeCard'
import { TonightCard } from '@/components/TonightCard'
import { button, card, PageTitle } from '@/components/ui'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const SORTS: RecipeSort[] = ['recent', 'title', 'time', 'cooked']

function toSort(raw: string | undefined): RecipeSort {
  return SORTS.includes(raw as RecipeSort) ? (raw as RecipeSort) : 'recent'
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; tag?: string | string[]; maxMinutes?: string; favorites?: string }>
}) {
  const { sort, tag, maxMinutes, favorites } = await searchParams
  // One tag arrives as a string, several as an array.
  const tags = [tag ?? []].flat().filter((name) => name !== '')
  const filtered = Boolean(tags.length > 0 || maxMinutes || favorites)
  const parsedMax = Number.parseInt(maxMinutes ?? '', 10)

  const [recipes, tagRows, onList, tonight] = await Promise.all([
    listRecipes({
      sort: toSort(sort),
      tags,
      maxMinutes: Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : undefined,
      favorites: favorites === '1',
    }),
    db.tag.findMany({ orderBy: { name: 'asc' } }),
    recipesOnList(),
    filtered ? [] : plannedTonight(new Date()),
  ])

  if (recipes.length === 0 && !filtered) {
    return (
      <div className={cn(card, 'mx-auto max-w-md px-6 py-14 text-center')}>
        <h1 className="text-2xl font-bold">No recipes yet</h1>
        <p className="mx-auto mt-2 max-w-xs text-(--color-ink-2)">
          Paste one in, import from a link, or type it out.
        </p>
        <Link href="/recipes/new" className={cn(button({ size: 'lg' }), 'mt-7')}>
          Add your first recipe
        </Link>
      </div>
    )
  }

  return (
    <>
      <PageTabs group="Recipes" current="/" />
      <TonightCard entries={tonight} />
      <PageTitle count={`${recipes.length} ${recipes.length === 1 ? 'recipe' : 'recipes'}`}>
        Recipes
      </PageTitle>
      <BrowseControls tags={tagRows.map((row) => row.name)} />
      {recipes.length === 0 ? (
        <p className="text-(--color-ink-2)">{tags.length > 1 ? 'No recipe has all of those tags.' : 'Nothing matches those filters.'}</p>
      ) : (
        <ul className="card-grid">
          {recipes.map((recipe) => (
            <li key={recipe.id}>
              <RecipeCard {...recipe} onList={onList.get(recipe.id) ?? 0} />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
