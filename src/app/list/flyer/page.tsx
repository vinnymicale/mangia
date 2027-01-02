import { ExternalLink } from 'lucide-react'
import { PageTabs } from '@/components/PageTabs'
import { PageTitle, button } from '@/components/ui'
import { flyerUrl, getChosenStore } from '@/lib/config'
import { getFlyerPage } from '@/lib/db/flyerPage'
import { formatFlyerDates } from '@/lib/flyer/flyer-shared'
import { calendarDay } from '@/lib/plan/dates'
import { STORES } from '@/lib/flyer/stores'
import StoreBar from '../StoreBar'
import FlyerBrowser from './FlyerBrowser'
import LoadFlyer from './LoadFlyer'

export const dynamic = 'force-dynamic'

export default async function FlyerPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string }>
}) {
  const [{ show }, flyer, store] = await Promise.all([
    searchParams,
    getFlyerPage(),
    getChosenStore(),
  ])
  const expired = flyer !== null && flyer.endsOn < calendarDay(new Date())

  return (
    <div>
      <PageTabs group="Shopping" current="/list/flyer" />
      <PageTitle
        lede={
          flyer
            ? `${store.name}, ${formatFlyerDates(flyer)}`
            : store.ready
              ? `Load the ${store.name} flyer to see what is on sale.`
              : `Choose which ${store.name} you shop at to see what is on sale.`
        }
        action={
          <a
            className={button({ variant: 'secondary', size: 'sm' })}
            href={STORES[store.id].flyerPage}
            target="_blank"
            rel="noreferrer"
          >
            View on {store.name}
            <ExternalLink className="size-3.5" aria-hidden />
          </a>
        }
      >
        Store flyer
      </PageTitle>
      <StoreBar store={store} />
      {expired && (
        <p className="mb-4 text-[13px] text-(--color-alert)">
          This flyer has expired. Load the current one before you shop.
        </p>
      )}
      {store.ready && (
        // By store, so that one's message does not stay for the other.
        <LoadFlyer
          key={`load ${store.id} ${store.locationKey}`}
          url={store.id === 'market-basket' ? flyerUrl() : null}
        />
      )}
      {flyer && (
        <FlyerBrowser
          key={`browse ${store.id} ${store.locationKey}`}
          store={flyer.store}
          products={flyer.products}
          deals={flyer.deals}
          questions={flyer.questions}
          recipesListed={flyer.recipesListed}
          showQuestions={show === 'matches'}
        />
      )}
    </div>
  )
}
