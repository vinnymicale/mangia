import { BackLink, PageTitle, card } from '@/components/ui'
import { flyerUrl } from '@/lib/config'
import { getLatestFlyer } from '@/lib/db/flyer'
import { listFlyerPairings } from '@/lib/db/flyerMatch'
import { formatFlyerDates, formatSale } from '@/lib/flyer/flyer-shared'
import { calendarDay } from '@/lib/plan/dates'
import { cn } from '@/lib/utils'
import LoadFlyer from './LoadFlyer'
import MatchReview from './MatchReview'

export const dynamic = 'force-dynamic'

type Item = NonNullable<Awaited<ReturnType<typeof getLatestFlyer>>>['items'][number]

function byDepartment(items: Item[]): [string, Item[]][] {
  const groups = new Map<string, Item[]>()
  for (const item of items) {
    const key = item.department ?? 'Other'
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
}

export default async function FlyerPage() {
  const flyer = await getLatestFlyer()
  const pairs = flyer
    ? (await listFlyerPairings(flyer)).map(({ item, ...pair }) => ({
        ...pair,
        externalId: item.externalId,
        product: item.name,
        description: item.description,
        sale: formatSale(item),
      }))
    : []
  const expired = flyer !== null && flyer.endsOn < calendarDay(new Date())

  return (
    <div className="space-y-6">
      <div>
        <BackLink href="/plan">Plan</BackLink>
        <PageTitle
          count={flyer ? `${flyer.items.length} products` : undefined}
          lede={
            flyer
              ? `Market Basket, ${formatFlyerDates(flyer)}`
              : 'Load the Market Basket flyer to see what is on sale.'
          }
        >
          Store flyer
        </PageTitle>
        {expired && (
          <p className="mb-4 text-[13px] text-(--color-alert)">
            This flyer has expired. Load the current one before you shop.
          </p>
        )}
        <LoadFlyer url={flyerUrl()} />
      </div>

      {flyer && pairs.length > 0 && <MatchReview pairs={pairs} />}

      {flyer && (
        <div className="card-columns">
          {byDepartment(flyer.items).map(([department, items]) => (
            <section key={department} className={cn(card, 'overflow-hidden py-1.5')}>
              <h2 className="eyebrow px-6 pt-3 pb-1.5">{department}</h2>
              <ul>
                {items.map((item) => (
                  <li key={item.id} className="flex items-baseline gap-4 px-6 py-2 text-sm">
                    <span className="min-w-0 flex-1">{item.name}</span>
                    <span className="tnum shrink-0 text-right text-[13px] font-semibold text-(--color-accent)">
                      {formatSale(item)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
