import { test, expect, type APIRequestContext } from '@playwright/test'

// The e2e database persists across runs and across tests in a run, so each test
// seeds uniquely-titled recipes. Shared titles like a bare "Pancakes" become
// strict-mode-ambiguous on the second run, and the /lists picker renders every
// recipe every other spec has ever seeded.
async function seed(request: APIRequestContext, suffix: string) {
  const a = await request.post('/api/recipes', {
    data: {
      title: `Pancakes ${suffix}`,
      instructions: 'Mix and fry.',
      ingredients: [
        { quantity: 2, unit: 'cup', ingredient: `flour ${suffix}`, rawText: '2 cups flour' },
        { quantity: 1, unit: 'cup', ingredient: `milk ${suffix}`, rawText: '1 cup milk' },
      ],
      tags: [suffix],
    },
  })
  const b = await request.post('/api/recipes', {
    data: {
      title: `Waffles ${suffix}`,
      instructions: 'Mix and press.',
      ingredients: [
        { quantity: 4, unit: 'tablespoon', ingredient: `flour ${suffix}`, rawText: '4 tbsp flour' },
      ],
      tags: [suffix],
    },
  })
  return [(await a.json()).id as string, (await b.json()).id as string]
}

test('merges compatible quantities across recipes', async ({ page, request }) => {
  const id = `merge-${Date.now()}`
  await seed(request, id)
  await page.goto('/lists')
  // Found by name, then by ingredient. The first choice stays while searching.
  const search = page.getByLabel('Search recipes to add')
  await search.fill(`pancakes ${id}`)
  await expect(page.getByRole('list', { name: 'Recipes' }).getByRole('checkbox')).toHaveCount(1)
  await page.getByRole('checkbox', { name: `Pancakes ${id}` }).check()
  await search.fill(`flour ${id}`)
  await page.getByRole('checkbox', { name: `Waffles ${id}` }).check()
  await search.fill('zzz nothing')
  await expect(page.getByText('No recipe matches that.')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Chosen recipes' }).getByRole('listitem')).toHaveCount(2)
  await page.getByRole('button', { name: /Make a list from 2 recipes/ }).click()

  // 2 cups + 4 tbsp = 2.25 cups, attributed to both recipes. Asserted on the
  // row rather than one text node: the measure and the attribution each sit in
  // their own column, so they are siblings of the name rather than one string.
  const merged = page.getByRole('listitem').filter({ hasText: `flour ${id}` })
  await expect(merged).toContainText('2.25 cup')

  // Both source recipes are named, in either order -- the merge collapses two
  // rows into one, and the row has to say which recipes it is standing in for.
  // Order is not part of the contract, so it is not asserted.
  await expect(merged).toContainText(`Pancakes ${id}`)
  await expect(merged).toContainText(`Waffles ${id}`)
})

test('checks off and adds items', async ({ page, request }) => {
  const id = `check-${Date.now()}`
  const [recipeId] = await seed(request, id)
  const response = await request.post('/api/lists', { data: { recipeIds: [recipeId] } })
  const listId = (await response.json()).id as string

  await page.goto(`/lists/${listId}`)
  await page.getByRole('checkbox').first().check()
  await expect(page.getByRole('checkbox').first()).toBeChecked()

  await page.getByLabel('Add an item').fill(`paper towels ${id}`)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText(`paper towels ${id}`)).toBeVisible()

  // The checked state survives a reload.
  await page.reload()
  await expect(page.getByRole('checkbox').first()).toBeChecked()
})

test('shows progress and clears the checked items', async ({ page, request }) => {
  const id = `clear-${Date.now()}`
  const [recipeId] = await seed(request, id)
  const response = await request.post('/api/lists', { data: { recipeIds: [recipeId] } })
  const listId = (await response.json()).id as string

  await page.goto(`/lists/${listId}`)
  const before = await page.getByRole('checkbox').count()
  await expect(page.getByRole('status')).toHaveText(`0 of ${before} in the basket`)

  await page.getByRole('checkbox').first().check()
  await expect(page.getByRole('status')).toHaveText(`1 of ${before} in the basket`)

  await page.getByRole('button', { name: 'Clear 1 checked' }).click()
  await expect(page.getByRole('checkbox')).toHaveCount(before - 1)
  await expect(page.getByRole('status')).toHaveText(`0 of ${before - 1} in the basket`)

  // The removal is real, not just local state.
  await page.reload()
  await expect(page.getByRole('checkbox')).toHaveCount(before - 1)
})

test('deletes a list from the index after confirming', async ({ page, request }) => {
  const id = `del-${Date.now()}`
  const [recipeId] = await seed(request, id)
  const response = await request.post('/api/lists', {
    data: { recipeIds: [recipeId], name: `Doomed ${id}` },
  })
  const listId = (await response.json()).id as string

  await page.goto('/lists')
  const row = page.getByRole('listitem').filter({ hasText: `Doomed ${id}` })
  await expect(row).toBeVisible()

  // The first click only arms the control -- the row must survive it, since
  // that is the whole point of asking before deleting.
  await row.getByRole('button', { name: `Delete Doomed ${id}` }).click()
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: 'Delete list' }).click()

  await expect(row).toHaveCount(0)
  // Gone from the server too, not just from the client cache.
  await page.reload()
  await expect(page.getByText(`Doomed ${id}`)).toHaveCount(0)
})

test('keeps a list when the confirmation is cancelled', async ({ page, request }) => {
  const id = `keep-${Date.now()}`
  const [recipeId] = await seed(request, id)
  const response = await request.post('/api/lists', {
    data: { recipeIds: [recipeId], name: `Spared ${id}` },
  })
  await response.json()

  await page.goto('/lists')
  const row = page.getByRole('listitem').filter({ hasText: `Spared ${id}` })
  await row.getByRole('button', { name: `Delete Spared ${id}` }).click()
  await row.getByRole('button', { name: 'Cancel' }).click()

  await page.reload()
  await expect(page.getByText(`Spared ${id}`)).toBeVisible()
})

test('shows a few recipes until asked for more, and filters by tag', async ({ page, request }) => {
  const id = `few-${Date.now()}`
  for (let i = 0; i < 5; i += 1) await seed(request, `${id}-${i}`)
  await page.goto('/lists')
  const boxes = page.getByRole('list', { name: 'Recipes' }).getByRole('checkbox')
  await expect(boxes).toHaveCount(8)
  await page.getByRole('button', { name: /^Show more/ }).click()
  await expect.poll(() => boxes.count()).toBeGreaterThan(8)
  await page.getByLabel('Tag', { exact: true }).selectOption(`${id}-3`)
  await expect(boxes).toHaveCount(2)
})

test('adds a recipe to a list from its card and from its page', async ({ page, request }) => {
  const id = `addto-${Date.now()}`
  const [, waffles] = await seed(request, id)

  // From the card, onto a new list, without opening the recipe.
  await page.goto(`/?tag=${id}`)
  await page.getByRole('button', { name: `Add Pancakes ${id} to a list` }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('New list name').fill(`Trip ${id}`)
  await dialog.getByRole('button', { name: 'New list' }).click()
  await expect(dialog.getByRole('status')).toContainText(`Added to Trip ${id}`)
  await expect(dialog.getByRole('button', { name: `Already on Trip ${id}` })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(page).toHaveURL(new RegExp(`tag=${id}`))

  // From the recipe's page, onto that same list.
  await page.goto(`/recipes/${waffles}`)
  await page.getByRole('button', { name: 'Add to list' }).click()
  await dialog.getByRole('button', { name: `Add to Trip ${id}` }).click()
  await dialog.getByRole('link', { name: 'Open it' }).click()
  await expect(page).toHaveURL(/\/lists\//)
  await expect(page.getByRole('listitem').filter({ hasText: `flour ${id}` })).toContainText('2.25 cup')
})
