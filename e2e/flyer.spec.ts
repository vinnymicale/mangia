import { readFileSync } from 'node:fs'
import { test, expect } from '@playwright/test'

const fixture = readFileSync('src/lib/flyer/__fixtures__/market-basket.json', 'utf8')

// The suite's flyer address is one the fetch guard refuses, so the download
// always fails here and the paste box is the way in.
test('falls back to pasting the flyer when it cannot be downloaded', async ({ page }) => {
  await page.goto('/plan')
  await page.getByRole('link', { name: 'Store flyer' }).click()
  await expect(page.getByLabel('Paste the flyer data')).toHaveCount(0)

  await page.getByRole('button', { name: 'Load this week’s flyer' }).click()
  await expect(page.getByRole('main').getByRole('alert')).toContainText('could not be downloaded')

  await page.getByLabel('Paste the flyer data').fill(fixture)
  await page.getByRole('button', { name: 'Use pasted flyer' }).click()
  await expect(page.getByRole('status')).toContainText('Loaded 41 products.')

  await expect(page.getByText('Market Basket, Dec 13 – Dec 26')).toBeVisible()
  const seafood = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Seafood' }) })
  await expect(
    seafood.getByRole('listitem').filter({ hasText: 'Norwegian Salmon' }),
  ).toContainText('$8.99/lb, 25% off')
})

test('asks about an uncertain match and remembers the answer', async ({ page, request }) => {
  await request.post('/api/recipes', {
    data: {
      title: `Roast cauliflower ${Date.now()}`,
      instructions: 'Roast.',
      ingredients: [{ quantity: 1, unit: null, ingredient: 'cauliflower florets', rawText: 'cauliflower florets' }],
    },
  })
  await request.post('/api/flyers/refresh', { data: { payload: JSON.parse(fixture) } })

  await page.goto('/flyer')
  const pair = 'cauliflower florets, Snow White Cauliflower'
  await page.getByRole('button', { name: `Yes: ${pair}` }).click()
  await expect(page.getByRole('button', { name: `Wrong match: ${pair}` })).toBeVisible()
  await expect(page.getByRole('button', { name: `Yes: ${pair}` })).toHaveCount(0)

  // Loading the flyer again does not bring the question back.
  await request.post('/api/flyers/refresh', { data: { payload: JSON.parse(fixture) } })
  await page.reload()
  await expect(page.getByRole('button', { name: `Yes: ${pair}` })).toHaveCount(0)

  await page.getByText(/Past answers/).click()
  await page.getByRole('button', { name: `Undo: ${pair}` }).click()
  await expect(page.getByRole('button', { name: `Yes: ${pair}` })).toBeVisible()
})
