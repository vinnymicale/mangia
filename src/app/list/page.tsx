import { listPickableRecipes } from '@/lib/db/recipes'
import { recipesOnList } from '@/lib/db/shoppingList'
import { ListTabs } from '@/components/ListTabs'
import { RecipePicker } from '@/components/RecipePicker'
import { ShoppingListView } from '@/components/ShoppingListView'
import { toListView } from '@/lib/list-shared'
import { getListLines } from './lines'

export const dynamic = 'force-dynamic'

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

  // The list comes first on a phone: in the store it is the only part in use.
  return (
    <>
      <ListTabs current="list" />
      <div className="grid grid-cols-1 items-start gap-14 xl:grid-cols-[minmax(0,1fr)_26rem] xl:gap-12">
        <ShoppingListView
          items={lines}
          recipes={recipes.map((recipe) => ({ ...recipe, times: onList.get(recipe.id) ?? 1 }))}
          initialView={toListView(view)}
        />
        <RecipePicker recipes={library} onList={Object.fromEntries(onList)} />
      </div>
    </>
  )
}
