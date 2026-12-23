import { test, expect } from '@playwright/test'
import { emptyList } from './empty-list'

test('makes a recipe for more people, from its page to the list', async ({ page, request }) => {
  await emptyList(request)
  const title = `Scaled Stew ${Date.now()}`
  const kale = `kale-${Date.now()}`
  const created = await request.post('/api/recipes', {
    data: {
      title, servings: 4, instructions: 'Simmer it.',
      ingredients: [{ quantity: 2, unit: 'cup', ingredient: kale, rawText: `2 cups ${kale}` }],
    },
  })
  const { id } = await created.json()

  await page.goto(`/recipes/${id}`)
  const more = page.getByRole('button', { name: 'More servings' })
  await more.click()
  await more.click()
  await expect(page).toHaveURL(/servings=6$/)
  const ingredients = page.getByRole('region', { name: 'Ingredients' })
  await expect(ingredients.getByText('3 cup')).toBeVisible()

  await page.getByRole('button', { name: 'Add to list' }).click()
  await expect(page.getByRole('group', { name: `Times to make ${title}` })).toContainText('1.5×')
  await page.getByRole('link', { name: 'Cook this' }).click()
  await expect(page.getByText('Amounts are for 6 servings.')).toBeVisible()
  await expect(page.getByText('3 cup')).toBeVisible()

  await page.goto('/list')
  await expect(page.getByRole('listitem').filter({ hasText: kale })).toContainText('3 cup')
})

test('tonight on the plan leads to cooking it, for the servings planned', async ({ page, request }) => {
  const title = `Tonight Pie ${Date.now()}`
  const created = await request.post('/api/recipes', {
    data: {
      title, servings: 2, instructions: 'Bake it.',
      ingredients: [{ quantity: 1, unit: 'cup', ingredient: 'peas', rawText: '1 cup peas' }],
    },
  })
  const { id } = await created.json()
  const now = new Date()
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-')
  const item = await request.post('/api/plan/items', {
    data: { weekStart: today, name: title, kind: 'recipe', source: 'mangia', recipeId: id, servings: 4 },
  })
  expect(item.ok()).toBe(true)
  const slot = await request.post('/api/plan/slots', {
    data: { itemId: (await item.json()).id, date: today, meal: 'dinner', memberId: null },
  })
  expect(slot.ok()).toBe(true)

  await page.goto('/plan')
  await expect(page.getByRole('link', { name: title, exact: true })).toHaveAttribute('href', `/recipes/${id}?servings=4`)

  await page.goto('/')
  await page.getByRole('link', { name: `Cook ${title}` }).click()
  await expect(page).toHaveURL(`/recipes/${id}/cook?servings=4`)
  await expect(page.getByText('2 cup')).toBeVisible()
  await request.delete(`/api/recipes/${id}`)
  await request.delete(`/api/plan/items/${(await item.json()).id}`)
})
