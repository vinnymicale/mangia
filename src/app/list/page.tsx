import Link from 'next/link'
import { MapPin } from 'lucide-react'
import { listPickableRecipes } from '@/lib/db/recipes'
import { plannedWeeks } from '@/lib/db/plan'
import { recipesOnList } from '@/lib/db/shoppingList'
import { PageTabs } from '@/components/PageTabs'
import { RecipePicker } from '@/components/RecipePicker'
import { ShoppingListView } from '@/components/ShoppingListView'
import { toListView } from '@/lib/list-shared'
import { listQuickAdds } from '@/lib/db/quickAdds'
import { quickAddSales } from '@/lib/db/quickAddSales'
import { formatMacros } from '@/lib/plan/macros'
import { calendarDay, isoDay, monthDay, weekLabel, weekStartsBetween } from '@/lib/plan/dates'
import { getListLines } from './lines'

export const dynamic = 'force-dynamic'

/** How far ahead recipes can be sent to Plan. */
const WEEKS_AHEAD = 8

export default async function ListPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>
}) {
  const [{ view }, { lines, recipes, store }, library, onList, quickAdds] = await Promise.all([
    searchParams,
    getListLines(),
    listPickableRecipes(),
    recipesOnList(),
    listQuickAdds(),
  ])

  const today = new Date()
  const snacks = quickAdds.filter((quickAdd) => quickAdd.autoMeals.includes('snack'))
  const onSale = await quickAddSales(snacks, today, calendarDay(today))
  const snackOptions = snacks
    .map((snack) => ({
      id: snack.id,
      name: snack.name,
      facts: formatMacros(snack),
      sale: onSale.get(snack.id) ?? null,
    }))
    .sort((a, b) => Number(b.sale !== null) - Number(a.sale !== null))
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
      <p className="-mt-2 mb-6 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-(--color-ink-2)">
        <MapPin className="size-4 shrink-0 text-(--color-accent)" aria-hidden />
        Sale prices:
        <Link className="font-semibold text-(--color-ink) underline underline-offset-2" href="/list/flyer">
          {store.label}
        </Link>
        {!store.ready
          ? '(no location chosen)'
          : store.pricesUntil
            ? `until ${store.pricesUntil}`
            : '(no current flyer loaded)'}
      </p>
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
          snackOptions={snackOptions}
          initialView={toListView(view)}
        />
        <RecipePicker recipes={library} onList={Object.fromEntries(onList)} />
      </div>
    </>
  )
}
