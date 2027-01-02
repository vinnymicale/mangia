import { BackLink } from '@/components/ui'
import { PrintButton } from '@/components/PrintButton'
import { groupByAisle, inAisleOrder, toListView } from '@/lib/list-shared'
import type { ShoppingItemView } from '@/components/ShoppingListView'
import { cn, formatQuantity } from '@/lib/utils'
import { getListLines } from '../lines'

export const dynamic = 'force-dynamic'

const TODAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

/** The list on paper, in whichever order it was being looked at. */
export default async function PrintListPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>
}) {
  const view = toListView((await searchParams).view)
  const { lines, store } = await getListLines()
  // Nobody needs paper to tell them about what is already bought.
  const left = lines.filter((line) => !line.checked)
  const bought = lines.length - left.length
  const food = left.filter((line) => !line.snack)
  const snacks = left.filter((line) => line.snack)
  const groups: (readonly [string | null, typeof left])[] =
    view === 'aisle' ? groupByAisle(inAisleOrder(food)) : food.length > 0 ? [[null, food]] : []

  return (
    <div className="print-card">
      <div className="print:hidden">
        <BackLink href={view === 'aisle' ? '/list?view=aisle' : '/list'}>Shopping list</BackLink>
      </div>

      <article className="mx-auto max-w-[42rem]">
        <header className="flex items-baseline justify-between gap-4 border-b-2 border-(--color-ink) pb-3">
          <h1 className="font-serif text-[30px] leading-[1.05] font-extrabold tracking-[-0.03em] italic">
            Shopping list
          </h1>
          <p className="text-[12px] text-(--color-ink-2)">{TODAY.format(new Date())}</p>
        </header>

        {left.some((line) => line.sale !== null) && (
          <p className="mt-2 text-[12px] text-(--color-ink-2)">
            Sale prices: {store.label}, until {store.pricesUntil}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <p className="text-[13px] text-(--color-ink-2)">
            {view === 'aisle' ? 'Grouped by aisle.' : 'In the order of your list.'}
            {bought > 0 && ` ${bought} already checked off, so not printed.`}
          </p>
          <PrintButton />
        </div>

        {left.length === 0 ? (
          <p className="mt-6 text-(--color-ink-2)">Nothing left to buy.</p>
        ) : (
          /* Two columns: these are short lines, and one column would run a
             week's shop onto a second sheet. */
          <div className="mt-6 columns-2 gap-8 max-sm:columns-1 print:columns-2">
            {groups.map(([aisle, rows]) => (
              <Section key={aisle ?? 'all'} title={aisle}>
                <Lines rows={rows} />
              </Section>
            ))}
            <Section title="Snacks">
              {snacks.length > 0 ? (
                <Lines rows={snacks} />
              ) : (
                /* Room to write some in. */
                <div aria-hidden>
                  {[0, 1, 2].map((blank) => (
                    <p key={blank} className="flex items-end gap-2.5 py-1">
                      <span className={BOX} />
                      <span className="h-6 flex-1 border-b border-(--color-border-hi)" />
                    </p>
                  ))}
                </div>
              )}
            </Section>
          </div>
        )}
      </article>
    </div>
  )
}

const BOX = 'size-3.5 shrink-0 border-[1.5px] border-(--color-ink)'

function Section({ title, children }: { title: string | null; children: React.ReactNode }) {
  return (
    <section className="mb-5">
      {title !== null && (
        <h2 className="eyebrow mb-1.5 break-after-avoid border-b border-(--color-border) pb-1">{title}</h2>
      )}
      {children}
    </section>
  )
}

function Lines({ rows }: { rows: ShoppingItemView[] }) {
  return (
    <ul>
      {rows.map((row) => (
        <li
          key={row.id}
          className="flex break-inside-avoid gap-2.5 py-1 text-[14px] leading-[1.4] print:text-[11.5pt]"
        >
          <span aria-hidden className={cn(BOX, 'mt-[3px]')} />
          <span>
            {row.quantity !== null || row.unit !== null ? (
              <span className="tnum font-semibold">
                {[formatQuantity(row.quantity), row.unit].filter(Boolean).join(' ')}{' '}
              </span>
            ) : null}
            {row.name}
            {row.sale && (
              <span className="block text-[11.5px] text-(--color-ink-2) print:text-[9pt]">
                Sale: {row.sale.note}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  )
}
