import { readFileSync } from 'node:fs'
import { test, expect, type APIRequestContext } from '@playwright/test'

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

async function seed(request: APIRequestContext, title: string, ingredients: string[]) {
  const response = await request.post('/api/recipes', {
    data: {
      title,
      instructions: 'Cook.',
      servings: 2,
      prepMinutes: 5,
      cookMinutes: 10,
      ingredients: ingredients.map((ingredient) => ({
        quantity: 1, unit: 'pound', ingredient, rawText: `1 lb ${ingredient}`,
      })),
    },
  })
  return (await response.json()).id as string
}

test('plans a week from the flyer and makes a list', async ({ page, request }) => {
  const id = Date.now()
  await seed(request, `Pork supper ${id}`, ['pork tenderloin', `kale ${id}`])
  await seed(request, `Plain supper ${id}`, [`turnip ${id}`])
  const week = monday(8)

  await page.goto(`/plan?from=${week}&weeks=1`)
  await page.getByRole('link', { name: 'Plan this week’s shop' }).click()
  await expect(page).toHaveURL(new RegExp(`/plan/shop\\?week=${week}`))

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

  await page.goto(`/plan/shop?week=${week}`)
  await expect(status).toHaveText('2 of 6 picked')
  await page.getByRole('button', { name: 'Make shopping list' }).last().click()
  await expect(page).toHaveURL(/\/lists\//)
  await expect(page.getByText(`turnip ${id}`)).toBeVisible()
  await expect(page.getByText('pork tenderloin')).toBeVisible()
})

test('works on a phone, with the tally always in view', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const id = Date.now()
  await seed(request, `Phone supper ${id}`, [`leek ${id}`])
  await page.goto(`/plan/shop?week=${monday(9)}`)

  await page.getByLabel('Search all recipes').fill(`leek ${id}`)
  await page.getByRole('region', { name: 'All recipes' }).getByRole('button', { name: `Add Phone supper ${id}` }).click()
  const week = page.getByRole('complementary', { name: 'Your week' })
  await expect(week.getByRole('status')).toHaveText('1 of 8 picked')

  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(week.getByRole('status')).toBeInViewport()
  await week.getByRole('button', { name: 'Show' }).click()
  await week.getByRole('button', { name: `Remove Phone supper ${id}` }).click()
  await expect(week.getByRole('status')).toHaveText('0 of 8 picked')
})
