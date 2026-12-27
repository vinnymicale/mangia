import { test, expect } from '@playwright/test'

test('parses a pasted ingredient blob into editable rows', async ({ page }) => {
  await page.goto('/recipes/new')
  await page.getByLabel('Link or recipe').fill('2 cups flour\n1 tsp salt\na glug of olive oil')
  await page.getByRole('button', { name: 'Continue' }).click()

  await expect(page.getByLabel('Ingredient for line 1')).toHaveValue('flour')
  await expect(page.getByLabel('Quantity for line 1')).toHaveValue('2')
  await expect(page.getByLabel('Ingredient for line 3')).toBeVisible()
  await expect(page.getByRole('button', { name: /clean up/i })).toBeVisible()
})

test('splits a whole pasted recipe into the form', async ({ page }) => {
  await page.goto('/recipes/new')
  await page.getByLabel('Link or recipe').fill(
    'Quick Beans\nServes 4\nCook time: 20 minutes\n\nIngredients\n2 cans beans\n1 onion, diced\n\nMethod\nFry the onion.\nAdd the beans and warm through.',
  )
  await page.getByRole('button', { name: 'Continue' }).click()

  await expect(page.getByLabel('Title')).toHaveValue('Quick Beans')
  await expect(page.getByLabel('Ingredient for line 2')).toHaveValue('onion')
  await expect(page.getByLabel('Instructions')).toHaveValue('Fry the onion.\nAdd the beans and warm through.')
})

test('takes a link in the same box', async ({ page }) => {
  await page.route('**/api/import', (route) =>
    route.fulfill({ status: 502, json: { error: 'That page could not be read.' } }),
  )
  await page.goto('/recipes/new')
  await page.getByLabel('Link or recipe').fill('Try this https://example.com/beans')
  await page.getByRole('button', { name: 'Import from link' }).click()
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('That page could not be read.')
})

test('saves a typed recipe end to end', async ({ page }) => {
  await page.goto('/recipes/new')
  await page.getByRole('button', { name: /type it out/i }).click()
  const title = `Test Pasta ${Date.now()}`
  await page.getByLabel('Title').fill(title)
  await page.getByRole('button', { name: 'Add ingredient' }).click()
  await page.getByLabel('Quantity for line 1').fill('200')
  await page.getByLabel('Unit for line 1').fill('g')
  // A unique name guarantees the unknown-ingredient confirmation appears; a
  // shared name like "spaghetti" may already be in the library from another spec.
  await page.getByLabel('Ingredient for line 1').fill(`noodle ${Date.now()}`)
  await page.getByLabel('Instructions').fill('Boil it.')

  await page.getByRole('button', { name: 'Save recipe' }).click()
  // First save surfaces the unknown-ingredient confirmation.
  await expect(page.getByText('New to your library')).toBeVisible()
  await page.getByRole('button', { name: 'Confirm and save' }).click()

  await expect(page.getByRole('heading', { name: title })).toBeVisible()
})

test('matches one new line to two ingredients already in the library', async ({ page, request }) => {
  const id = Date.now()
  await request.post('/api/recipes', {
    data: {
      title: `Seed ${id}`, instructions: '', tags: [`diet-${id}`],
      ingredients: [{ ingredient: `salt ${id}` }, { ingredient: `pepper ${id}` }],
    },
  })
  await page.goto('/recipes/new')
  await page.getByLabel('Link or recipe').fill(`1 tsp salt & pepper mix ${id}\n2 cups oddity ${id}\n3 cups stray ${id}`)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Title').fill(`Matched ${id}`)
  await page.getByRole('combobox', { name: 'Tags' }).fill(`diet ${id}`)
  await page.getByRole('option', { name: `diet-${id}` }).click()
  await page.getByRole('button', { name: 'Save recipe' }).click()

  await expect(page.getByText('New to your library')).toBeVisible()
  await page.getByRole('button', { name: 'Remove line 2' }).click()
  await expect(page.getByLabel('Quantity for line 2')).toHaveValue('3')
  await expect(page.getByRole('combobox', { name: `Same as, for oddity ${id}` })).toHaveCount(0)

  const match = page.getByRole('combobox', { name: `Same as, for salt & pepper mix ${id}` })
  await match.fill(`salt ${id}`)
  await match.press('Enter')
  await match.fill(`pepper ${id}`)
  await match.press('Enter')
  await page.getByRole('button', { name: 'Confirm and save' }).click()

  await expect(page.getByRole('heading', { name: `Matched ${id}` })).toBeVisible()
  // Also named in the closed nutrition breakdown, which comes first.
  await expect(page.getByText(`salt ${id}`, { exact: true }).last()).toBeVisible()
  await expect(page.getByText(`pepper ${id}`, { exact: true }).last()).toBeVisible()
})
