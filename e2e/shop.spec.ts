import { readFileSync } from 'node:fs'
import { test, expect, type APIRequestContext } from '@playwright/test'
import { emptyList } from './empty-list'

const flyer = JSON.parse(readFileSync('src/lib/flyer/__fixtures__/market-basket.json', 'utf8'))

const DAY = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

/** The fixture with dates around today, since an expired flyer is not ranked on. */
function currentFlyer() {
  const at = (days: number) => DAY.format(new Date(Date.now() + days * 86_400_000))
  return { ...flyer, dates: { start_date: at(-3), end_date: at(10) } }
}

/** A week no other test uses, far enough off that nothing counts as recent. */
function monday(weeksAhead: number): string {
  const now = new Date()
  const offset = (now.getUTCDay() + 6) % 7
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset + weeksAhead * 7))
    .toISOString()
    .slice(0, 10)
}

async function seed(request: APIRequestContext, title: string, ingredients: string[], quantity = 1) {
  const response = await request.post('/api/recipes', {
    data: {
      title,
      instructions: 'Cook.',
      servings: 2,
      prepMinutes: 5,
      cookMinutes: 10,
      ingredients: ingredients.map((ingredient) => ({
        quantity, unit: 'pound', ingredient, rawText: `${quantity} lb ${ingredient}`,
      })),
    },
  })
  return (await response.json()).id as string
}

test.beforeEach(({ request }) => emptyList(request))

test('plans a week from the flyer and fills the list', async ({ page, request }) => {
  const id = Date.now()
  await seed(request, `Pork supper ${id}`, ['pork tenderloin', `kale ${id}`])
  await seed(request, `Plain supper ${id}`, [`turnip ${id}`])
  const week = monday(8)

  // Opened from the list for this week, with the weeks either side a step away.
  await page.goto('/list')
  await page.getByRole('link', { name: 'Plan this week’s shop' }).click()
  await expect(page).toHaveURL(/\/list\/shop$/)
  await page.getByRole('link', { name: 'Next week' }).click()
  await expect(page).toHaveURL(new RegExp(`/list/shop\\?week=${monday(1)}`))
  await page.goto(`/list/shop?week=${week}`)

  // Choose a count. It starts at the default, and is remembered for this week.
  const status = page.getByRole('complementary', { name: 'Your week' }).getByRole('status')
  await expect(status).toHaveText('0 of 8 picked')
  await page.getByRole('button', { name: 'One fewer recipe' }).click()
  await page.getByRole('button', { name: 'One fewer recipe' }).click()
  await expect(status).toHaveText('0 of 6 picked')

  // Load the flyer. The download is refused here, so it is pasted.
  await page.getByRole('button', { name: 'Load this week’s flyer' }).click()
  await page.getByLabel('Paste the flyer data').fill(JSON.stringify(currentFlyer()))
  await page.getByRole('button', { name: 'Use pasted flyer' }).click()
  await expect(page.getByText(/before this week starts/)).toBeVisible()

  // The one with something on sale is suggested, and says so.
  const suggestion = page
    .getByRole('region', { name: 'Suggested' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: `Pork supper ${id}` }) })
  await expect(suggestion).toContainText('Pork tenderloin $2.69/lb, 18% off')
  await suggestion.getByRole('button', { name: `Add Pork supper ${id}` }).click()
  await expect(status).toHaveText('1 of 6 picked')
  await expect(suggestion).toHaveCount(0)

  // Something that was not suggested, found by what is in it.
  await page.getByLabel('Search all recipes').fill(`turnip ${id}`)
  await page
    .getByRole('region', { name: 'All recipes' })
    .getByRole('button', { name: `Add Plain supper ${id}` })
    .click()
  await expect(status).toHaveText('2 of 6 picked')

  // Same record as the Plan board.
  await page.goto(`/plan?from=${week}&weeks=1`)
  await expect(page.getByText(`Pork supper ${id}`).first()).toBeVisible()

  await page.goto(`/list/shop?week=${week}`)
  await expect(status).toHaveText('2 of 6 picked')
  await page.getByRole('button', { name: 'Add to shopping list' }).last().click()
  await expect(page).toHaveURL(/\/list$/)
  const items = page.getByRole('list', { name: 'Items' })
  await expect(items.getByText(`turnip ${id}`)).toBeVisible()
  await expect(items.getByText('pork tenderloin', { exact: true })).toBeVisible()
})

test('works on a phone, with the tally always in view', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const id = Date.now()
  await seed(request, `Phone supper ${id}`, [`leek ${id}`])
  await page.goto(`/list/shop?week=${monday(9)}`)

  await page.getByLabel('Search all recipes').fill(`leek ${id}`)
  await page.getByRole('region', { name: 'All recipes' }).getByRole('button', { name: `Add Phone supper ${id}` }).click()
  const week = page.getByRole('complementary', { name: 'Your week' })
  await expect(week.getByRole('status')).toHaveText('1 of 8 picked')

  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(week.getByRole('status')).toBeInViewport()
  await week.getByRole('button', { name: 'Show picks' }).click()
  await week.getByRole('button', { name: `Remove Phone supper ${id}` }).click()
  await expect(week.getByRole('status')).toHaveText('0 of 8 picked')
})

test('adds to a half-shopped list without touching what was bought', async ({ page, request }) => {
  const id = Date.now()
  const staple = `house seasoning ${id}`
  await seed(request, `First ${id}`, ['pork tenderloin', `kale ${id}`, `rice ${id}`, staple])
  await seed(request, `Second ${id}`, ['pork tenderloin', `beans ${id}`, staple])
  await seed(request, `Third ${id}`, [`kale ${id}`, `corn ${id}`], 2)
  await request.post('/api/staples', { data: { name: staple } })
  expect((await request.post('/api/flyers/refresh', { data: { payload: currentFlyer() } })).ok()).toBe(true)
  const week = monday(10)

  const pick = async (title: string) => {
    await page.getByLabel('Search all recipes').fill(title)
    await page
      .getByRole('region', { name: 'All recipes' })
      .getByRole('button', { name: `Add ${title}` })
      .click()
  }
  const status = page.getByRole('complementary', { name: 'Your week' }).getByRole('status')
  await page.goto(`/list/shop?week=${week}`)
  await pick(`First ${id}`)
  await expect(status).toHaveText('1 of 8 picked')
  await pick(`Second ${id}`)
  await expect(status).toHaveText('2 of 8 picked')
  await page.getByRole('button', { name: 'Add to shopping list' }).last().click()
  await expect(page).toHaveURL(/\/list$/)

  const line = (name: string) =>
    page.getByRole('list', { name: 'Items' }).getByRole('listitem').filter({ hasText: name })
  const box = (name: string) => line(name).getByRole('checkbox')
  // Two recipes' pork on one line, with its price. The staple is left off.
  await expect(line('pork tenderloin')).toHaveCount(1)
  await expect(line('pork tenderloin')).toContainText('2 pound')
  await expect(line('pork tenderloin')).toContainText('$2.69/lb, 18% off')
  await expect(line(`rice ${id}`)).not.toContainText('% off')
  await expect(page.getByText(staple)).toHaveCount(0)

  await page.getByRole('button', { name: /^On sale/ }).click()
  await expect(line(`rice ${id}`)).toHaveCount(0)
  await expect(line('pork tenderloin')).toBeVisible()
  await page.getByRole('button', { name: /^On sale/ }).click()

  // Something typed in, then half the list bought.
  await page.getByLabel('Add an item').fill(`Foil ${id}`)
  await page.getByLabel('Add an item').press('Enter')
  await expect(line(`Foil ${id}`)).toBeVisible()
  for (const name of ['pork tenderloin', `kale ${id}`, `Foil ${id}`]) {
    const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok())
    await box(name).click()
    await saved
  }

  await page.goto(`/list/shop?week=${week}`)
  await pick(`Third ${id}`)
  await expect(status).toHaveText('3 of 8 picked')
  await page.getByRole('button', { name: 'Add 1 more to list' }).last().click()
  await expect(page).toHaveURL(/\/list$/)

  await expect(line(`corn ${id}`)).toBeVisible()
  await expect(box('pork tenderloin')).toBeChecked()
  await expect(box(`Foil ${id}`)).toBeChecked()
  await expect(box(`rice ${id}`)).not.toBeChecked()
  // The kale that was bought stays bought, and what is still needed is new.
  await expect(line(`kale ${id}`)).toHaveCount(2)
  await expect(line(`kale ${id}`).first()).toContainText('1 pound')
  await expect(box(`kale ${id}`).first()).toBeChecked()
  await expect(line(`kale ${id}`).last()).toContainText('2 pound')
  await expect(box(`kale ${id}`).last()).not.toBeChecked()

  // The week has nothing left to add.
  await page.goto(`/list/shop?week=${week}`)
  await expect(page.getByRole('link', { name: 'Open shopping list' }).last()).toBeVisible()
})

test('swaps a suggestion for another recipe using the same sale', async ({ page, request }) => {
  const id = Date.now()
  // More than fit on the page, since only what is not on it already is offered.
  await Promise.all(Array.from({ length: 14 }, (_, n) => seed(request, `Swap ${n} ${id}`, ['pork tenderloin'])))
  expect((await request.post('/api/flyers/refresh', { data: { payload: currentFlyer() } })).ok()).toBe(true)
  await page.goto(`/list/shop?week=${monday(11)}`)

  const suggested = page.getByRole('region', { name: 'Suggested' })
  const cards = suggested.getByRole('listitem').filter({ has: page.getByRole('heading') })
  const first = cards.filter({ hasText: 'Pork tenderloin $2.69/lb' }).first()
  const old = (await first.getByRole('heading').innerText()).trim()
  const before = await cards.getByRole('heading').allInnerTexts()

  await first.getByRole('button', { name: `Swap ${old}` }).click()
  const options = page.getByRole('dialog', { name: `Instead of ${old}` }).getByRole('region', { name: 'With pork tenderloin' })
  await expect(options).toContainText('$2.69/lb, 18% off')
  const pick = options.getByRole('button', { name: /^Swap in/ }).first()
  const next = (await pick.getAttribute('aria-label'))!.replace('Swap in ', '')
  await pick.click()

  // In the same place, and still there after a look at the recipe.
  const place = before.indexOf(old)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(cards.nth(place).getByRole('heading')).toHaveText(next)
  await expect(suggested.getByRole('heading', { name: old, exact: true })).toHaveCount(0)
  await cards.nth(place).getByRole('link', { name: next }).click()
  await expect(page).toHaveURL(/\/recipes\//)
  await page.goBack()
  await expect(cards.nth(place).getByRole('heading')).toHaveText(next)

  // Adding it does not bring the old one back.
  await cards.nth(place).getByRole('button', { name: `Add ${next}` }).click()
  await expect(page.getByRole('complementary', { name: 'Your week' }).getByRole('status')).toHaveText('1 of 8 picked')
  await expect(suggested.getByRole('heading', { name: old, exact: true })).toHaveCount(0)
})
