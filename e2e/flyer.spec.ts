import { readFileSync } from 'node:fs'
import { test, expect, type APIRequestContext } from './test'
import { emptyList } from './empty-list'

const fixture = readFileSync('src/lib/flyer/__fixtures__/market-basket.json', 'utf8')

const DAY = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

const loadFlyer = (request: APIRequestContext, dates?: { start_date: string; end_date: string }) =>
  request.post('/api/flyers/refresh', {
    data: { payload: { ...JSON.parse(fixture), ...(dates && { dates }) } },
  })

const addRecipe = (request: APIRequestContext, title: string, ingredient: string) =>
  request.post('/api/recipes', {
    data: {
      title,
      instructions: 'Roast.',
      ingredients: [{ quantity: 1, unit: null, ingredient, rawText: ingredient }],
    },
  })

// The suite's flyer address is one the fetch guard refuses, so the download
// always fails here and the paste box is the way in.
test('falls back to pasting the flyer when it cannot be downloaded', async ({ page }) => {
  await page.goto('/list')
  await page.getByRole('link', { name: 'Flyer', exact: true }).click()
  await expect(page).toHaveURL(/\/list\/flyer$/)
  await expect(page.getByLabel('Paste the flyer data')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'View on Market Basket' })).toHaveAttribute(
    'href',
    'https://www.shopmarketbasket.com/weekly-flyer/',
  )

  await page.getByRole('button', { name: 'Load this week’s flyer' }).click()
  await expect(page.getByRole('main').getByRole('alert')).toContainText('could not be downloaded')

  await page.getByLabel('Paste the flyer data').fill(fixture)
  await page.getByRole('button', { name: 'Use pasted flyer' }).click()
  await expect(page.getByRole('status')).toContainText('Loaded 41 products.')

  await expect(page.getByText('Market Basket, Dec 13 – Dec 26')).toBeVisible()
  const seafood = page.getByRole('region', { name: 'Seafood' })
  await expect(seafood.getByRole('listitem')).toHaveCount(0)
  await seafood.getByRole('button', { name: /^Seafood/ }).click()
  await expect(
    seafood.getByRole('listitem').filter({ hasText: 'Norwegian Salmon' }),
  ).toContainText('$8.99/lb, 25% off')
  await expect(page.getByRole('region', { name: 'Sushi' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Bakery' })).toHaveCount(0)
})

test('asks about an uncertain match and remembers the answer', async ({ page, request }) => {
  await addRecipe(request, `Roast cauliflower ${Date.now()}`, 'cauliflower florets')
  await loadFlyer(request)

  await page.goto('/list/flyer?show=matches')
  const pair = 'cauliflower florets, Snow White Cauliflower'
  await page.getByRole('button', { name: `Yes: ${pair}` }).click()
  await expect(page.getByRole('button', { name: `Wrong match: ${pair}` })).toBeVisible()
  await expect(page.getByRole('button', { name: `Yes: ${pair}` })).toHaveCount(0)

  // Loading the flyer again does not bring the question back.
  await loadFlyer(request)
  await page.reload()
  await expect(page.getByRole('button', { name: `Wrong match: ${pair}` })).toBeVisible()
  await expect(page.getByRole('button', { name: `Yes: ${pair}` })).toHaveCount(0)

  await page.getByText(/Past answers/).click()
  await page.getByRole('button', { name: `Undo: ${pair}` }).click()
  await expect(page.getByRole('button', { name: `Yes: ${pair}` })).toBeVisible()
})

test('searches the flyer and adds products and recipes to the list from it', async ({ page, request }) => {
  await emptyList(request)
  const title = `Flyer pork ${Date.now()}`
  await addRecipe(request, title, 'pork tenderloin')
  const at = (days: number) => DAY.format(new Date(Date.now() + days * 86_400_000))
  await loadFlyer(request, { start_date: at(-3), end_date: at(10) })
  await page.goto('/list/flyer')

  // Folded sections open on what a search finds, and the rest go.
  const search = page.getByLabel('Search the flyer')
  await search.fill('salmon norwegian')
  const seafood = page.getByRole('region', { name: 'Seafood' })
  const salmon = seafood.getByRole('listitem').filter({ hasText: 'Norwegian Salmon' })
  await expect(salmon).toBeVisible()
  await expect(page.getByRole('region', { name: 'Produce' })).toHaveCount(0)
  const link = salmon.getByRole('link', { name: /Norwegian Salmon/ })
  await expect(link).toHaveAttribute('href', /^https:\/\/www\.shopmarketbasket\.com\/product\//)
  await expect(link).toHaveAttribute('target', '_blank')
  await salmon.getByRole('button', { name: /^Add/ }).click()
  await expect(salmon).toContainText('On the list')

  await search.fill('pork tenderloin')
  const deals = page.getByRole('region', { name: 'On sale for your recipes' })
  await deals.getByRole('button', { name: /^pork tenderloin \d/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Recipes with pork tenderloin' })
  await dialog.getByRole('button', { name: `Add ${title} to the shopping list` }).click()
  await expect(dialog.getByRole('link', { name: `${title} is on the shopping list` })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // Still where they were, and the ingredient now counts as listed.
  await expect(search).toHaveValue('pork tenderloin')
  await expect(
    deals.getByRole('button', { name: 'pork tenderloin is on the shopping list', exact: true }),
  ).toBeVisible()

  await page.getByRole('link', { name: 'List', exact: true }).last().click()
  const items = page.getByRole('list', { name: 'Items' })
  await expect(items.getByRole('listitem').filter({ hasText: 'Norwegian Salmon' })).toContainText('$8.99/lb, 25% off')
  await expect(items.getByText('pork tenderloin', { exact: true })).toBeVisible()
})

test('switches to Stop & Shop, and keeps each store and location apart', async ({ page, request }) => {
  const basket = { data: { store: 'market-basket' } }
  await request.put('/api/flyers/store', basket)
  await addRecipe(request, `Romaine salad ${Date.now()}`, 'romaine hearts')
  const at = (days: number) => new Date(Date.now() + days * 86_400_000)
  await loadFlyer(request, { start_date: DAY.format(at(-3)), end_date: DAY.format(at(10)) })
  const payload = {
    ...JSON.parse(readFileSync('src/lib/flyer/__fixtures__/stop-and-shop.json', 'utf8')),
    flyer: { name: 'Weekly Ad', valid_from: at(-2).toISOString(), valid_to: at(5).toISOString() },
  }

  try {
    await page.goto('/list/flyer')
    const store = page.getByRole('region', { name: 'Store' })
    await expect(store.getByRole('radio', { name: 'Market Basket' })).toBeChecked()
    await store.getByText('Stop & Shop', { exact: true }).click()
    await expect(store.getByText('No location chosen')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Load this week’s flyer' })).toHaveCount(0)

    // The store directory is refused here too, which leaves the ZIP code.
    await store.getByRole('button', { name: 'Choose location' }).click()
    const dialog = page.getByRole('dialog', { name: 'Which Stop & Shop?' })
    await dialog.getByLabel('Town or street').fill('Q')
    await expect(dialog.getByRole('alert')).toContainText('use a ZIP code instead')
    await dialog.getByLabel('Or just a ZIP code').fill('02169')
    await dialog.getByRole('button', { name: 'Use ZIP code' }).click()
    await expect(store.getByText('ZIP code 02169')).toBeVisible()
    await expect(page.getByText('Load the Stop & Shop flyer to see what is on sale.')).toBeVisible()

    expect((await request.post('/api/flyers/refresh', { data: { payload } })).ok()).toBe(true)
    await page.reload()
    const deals = page.getByRole('region', { name: 'On sale for your recipes' })
    await expect(deals).toContainText('$2.49, 38% off, with digital coupon')
    await expect(deals).not.toContainText('Norwegian Salmon')
    await expect(deals.getByRole('link', { name: /Stop & Shop Romaine Hearts/ })).toHaveAttribute(
      'href',
      'https://stopandshop.com/product-search/Stop%20%26%20Shop%20Romaine%20Hearts',
    )

    // Planning and the list go by the same store.
    await page.goto('/list/shop')
    await expect(page.getByRole('region', { name: 'Store' }).getByText('ZIP code 02169')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Suggested' })).toContainText('with digital coupon')
    await page.goto('/list')
    await expect(page.getByRole('link', { name: 'Stop & Shop, ZIP code 02169' })).toBeVisible()

    // Another location has none of these prices.
    await request.put('/api/flyers/store', { data: { zip: '01801' } })
    await page.goto('/list/flyer')
    await expect(page.getByText('ZIP code 01801')).toBeVisible()
    await expect(page.getByText('38% off')).toHaveCount(0)
  } finally {
    await request.put('/api/flyers/store', basket)
  }
  await page.goto('/list/flyer')
  await expect(page.getByText(/^Market Basket, /)).toBeVisible()
})
