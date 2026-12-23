import { ListTabs } from '@/components/ListTabs'
import { PageTitle } from '@/components/ui'
import { flyerUrl } from '@/lib/config'
import { getFlyerPage } from '@/lib/db/flyerPage'
import { formatFlyerDates } from '@/lib/flyer/flyer-shared'
import { calendarDay } from '@/lib/plan/dates'
import FlyerBrowser from './FlyerBrowser'
import LoadFlyer from './LoadFlyer'

export const dynamic = 'force-dynamic'

export default async function FlyerPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string }>
}) {
  const [{ show }, flyer] = await Promise.all([searchParams, getFlyerPage()])
  const expired = flyer !== null && flyer.endsOn < calendarDay(new Date())

  return (
    <div>
      <ListTabs current="flyer" />
      <PageTitle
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
      {flyer && (
        <FlyerBrowser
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
