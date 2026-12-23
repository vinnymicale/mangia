import { listPickableRecipes } from '@/lib/db/recipes'
import { plannedWeeks } from '@/lib/db/plan'
import { recipesOnList } from '@/lib/db/shoppingList'
import { PageTabs } from '@/components/PageTabs'
import { RecipePicker } from '@/components/RecipePicker'
import { ShoppingListView } from '@/components/ShoppingListView'
import { toListView } from '@/lib/list-shared'
import { isoDay, monthDay, weekLabel, weekStartsBetween } from '@/lib/plan/dates'
import { getListLines } from './lines'

export const dynamic = 'force-dynamic'

/** How far ahead recipes can be sent to Plan. */
const WEEKS_AHEAD = 8

export default async function ListPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>
}) {
  const [{ view }, { lines, recipes }, library, onList] = await Promise.all([
    searchParams,
    getListLines(),
    listPickableRecipes(),
    recipesOnList(),
  ])

  const today = new Date()
  const planned = await plannedWeeks(recipes, today)
  const weeks = weekStartsBetween(today, WEEKS_AHEAD).map((start) => {
    const label = weekLabel(start, today)
    return {
      value: isoDay(start),
      label: label === null ? `Week of ${monthDay(start)}` : `${label} (${monthDay(start)})`,
    }
  })

  // The list comes first on a phone: in the store it is the only part in use.
  return (
    <>
      <PageTabs group="Shopping" current="/list" />
      <div className="grid grid-cols-1 items-start gap-14 xl:grid-cols-[minmax(0,1fr)_26rem] xl:gap-12">
        <ShoppingListView
          items={lines}
          recipes={recipes.map((recipe) => {
            const week = planned.get(recipe.id)
            return {
              ...recipe,
              times: onList.get(recipe.id) ?? 1,
              plannedFor: week ? monthDay(week) : null,
            }
          })}
          weeks={weeks}
          initialView={toListView(view)}
        />
        <RecipePicker recipes={library} onList={Object.fromEntries(onList)} />
      </div>
    </>
  )
}
