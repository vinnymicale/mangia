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
