import { notFound } from 'next/navigation'
import { getShoppingList } from '@/lib/db/shoppingList'
import { ShoppingListView, type SaleView } from '@/components/ShoppingListView'
import { calendarDay, isoDay } from '@/lib/plan/dates'
import UpdateList from './UpdateList'
import { BackLink, PageTitle } from '@/components/ui'

export const dynamic = 'force-dynamic'

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** The saved note, with the product and end date for as long as the flyer is kept. */
function saleView(
  note: string,
  item: { name: string; flyer: { endsOn: Date } } | null,
  today: Date,
): SaleView {
  if (item === null) return { note, detail: null, ended: false }
  const { endsOn } = item.flyer
  const ended = endsOn < today
  return { note, detail: `${item.name}, ${ended ? 'ended' : 'until'} ${DAY.format(endsOn)}`, ended }
}

export default async function ListPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const list = await getShoppingList(id)
  if (list === null) notFound()
  const today = calendarDay(new Date())

  // The recipes this list was built from, named once at the top. Answering
  // "where did this come from?" here keeps it off every individual row.
  const sources = [
    ...new Set(
      list.items.flatMap((item) => item.sources.map((source) => source.recipe.title)),
    ),
  ]

  return (
    <div>
      <BackLink href="/lists">Lists</BackLink>
      <PageTitle
        count={`${list.items.length} ${list.items.length === 1 ? 'item' : 'items'}`}
        action={list.weekStart && <UpdateList week={isoDay(list.weekStart)} />}
      >
        {list.name}
      </PageTitle>
      {sources.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-1.5">
          <span className="eyebrow mr-0.5">From</span>
          {sources.map((title) => (
            <span
              key={title}
              className="rounded-[5px] bg-(--color-accent-soft) px-2.5 py-1 font-serif text-xs font-medium text-(--color-accent) italic"
            >
              {title}
            </span>
          ))}
        </div>
      )}
      <ShoppingListView
        // The view keeps its own copy of the rows, so an update has to start it
        // afresh. Nothing else on this page asks the server for new ones.
        key={list.items.map((i) => `${i.id}:${i.quantity}:${i.unit}:${i.checked}:${i.saleNote}`).join()}
        listId={list.id}
        keepChecked={list.weekStart !== null}
        items={list.items.map((item) => ({
          id: item.id,
          name: item.ingredient?.name ?? item.manualText ?? '',
          quantity: item.quantity,
          unit: item.unit,
          checked: item.checked,
          note: item.note,
          category: item.ingredient?.category ?? null,
          sourceTitles: item.sources.map((source) => source.recipe.title),
          changeNote: item.changeNote,
          sale: item.saleNote === null ? null : saleView(item.saleNote, item.flyerItem, today),
        }))}
      />
    </div>
  )
}
