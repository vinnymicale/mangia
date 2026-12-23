import { ExternalLink } from 'lucide-react'
import { ListTabs } from '@/components/ListTabs'
import { PageTitle, button } from '@/components/ui'
import { flyerUrl } from '@/lib/config'
import { getFlyerPage } from '@/lib/db/flyerPage'
import { formatFlyerDates } from '@/lib/flyer/flyer-shared'
import { calendarDay } from '@/lib/plan/dates'
import FlyerBrowser from './FlyerBrowser'
import LoadFlyer from './LoadFlyer'

export const dynamic = 'force-dynamic'

/**
 * The store's page for the printed flyer. The PDF itself has a new address each
 * time, so this goes to the page that always has the current one.
 */
const PAPER_FLYER_URL = 'https://www.shopmarketbasket.com/view-classic-flyer/'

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
        action={
          <a
            className={button({ variant: 'secondary', size: 'sm' })}
            href={PAPER_FLYER_URL}
            target="_blank"
            rel="noreferrer"
          >
            View the paper flyer
            <ExternalLink className="size-3.5" aria-hidden />
          </a>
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
