import { test, expect } from '@playwright/test'

const PAGES = ['/', '/pantry', '/list', '/list/print', '/plan', '/list/shop', '/list/flyer', '/diary', '/staples', '/ingredients', '/settings']

test('no page scrolls sideways, from a phone to a large monitor', async ({ page }) => {
  for (const width of [360, 768, 1024, 1280, 2560]) {
    await page.setViewportSize({ width, height: 900 })
    for (const path of PAGES) {
      await page.goto(path)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(0)
    }
  }
})

test('the nav fits its bar on a small laptop', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/ingredients')
  const nav = page.getByRole('navigation', { name: 'Main' })
  const first = await nav.getByRole('link', { name: 'Recipes', exact: true }).boundingBox()
  const last = await nav.getByRole('link', { name: 'Settings' }).boundingBox()
  expect(last!.y).toBe(first!.y)
})

test('pages use the width of a large screen', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/settings')
  const main = await page.getByRole('main').boundingBox()
  expect(main!.width).toBeGreaterThan(1800)
})

test('the ingredients stay in view beside the method while it scrolls', async ({ page, request }) => {
  const res = await request.post('/api/recipes', {
    data: {
      title: 'Layout Long Braise',
      instructions: Array.from({ length: 30 }, (_, i) => `Braise for another hour, round ${i + 1}.`).join('\n'),
      ingredients: [{ quantity: 1, unit: 'pound', ingredient: 'beef shin', rawText: '1 lb beef shin' }],
    },
  })
  const { id } = await res.json()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/recipes/${id}`)
  await page.getByText('round 25.').scrollIntoViewIfNeeded()
  await expect(page.getByRole('region', { name: 'Ingredients' }).getByText('beef shin')).toBeInViewport()
})
