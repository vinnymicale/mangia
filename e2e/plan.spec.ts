import { test, expect } from './test'

// The e2e database persists across runs and across tests in a run, so every
// name this spec types carries a unique suffix. A bare "Pancakes" would be
// strict-mode-ambiguous on the second run, and the plan pool shows every item
// any earlier run left in the week.
const EXPORT = JSON.stringify({
  bundles: [
    { id: 'b1', pairing: { name: 'Creamy Mushroom + Greens Fusilli' }, order_details: [] },
    {
      id: 'b2',
      pairing: null,
      order_details: [
        { product_id: 'p1', quantity: 1 },
        { product_id: 'p2', quantity: 2 },
      ],
    },
  ],
  products: [
    { id: 'p1', name: 'Chicken Tikka Masala', is_meal: true },
    { id: 'p2', name: 'Blueberries', is_meal: false },
  ],
})

test('plans a week', async ({ page, request }) => {
  const id = `plan-${Date.now()}`
  const recipe = `Skillet Gnocchi ${id}`
  const manual = `Leftovers ${id}`

  await request.post('/api/recipes', {
    data: {
      title: recipe,
      instructions: 'Crisp the gnocchi, wilt the greens.',
      ingredients: [
        { quantity: 1, unit: 'pound', ingredient: `gnocchi ${id}`, rawText: '1 lb gnocchi' },
      ],
      tags: [id],
    },
  })

  await page.goto('/plan')

  // The first week on the page is the one everything below is planned into.
  const week = page.getByRole('region', { name: /^Week of/ }).first()
  const pool = week.getByRole('list', { name: 'This week' })

  // Search pulls a Mangia recipe into the week's pool.
  await week.getByLabel('Search Mangia recipes').fill(recipe)
  await week.getByRole('button', { name: recipe }).click()
  await expect(pool.getByText(recipe)).toBeVisible()

  // A typed name joins it, for the meals that were never saved as recipes.
  await week.getByLabel('Type a name').fill(manual)
  await week.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(pool.getByText(manual)).toBeVisible()

  const days = week.getByRole('group', { name: /^(Mon|Tue)/ })
  const monday = days.nth(0)
  const tuesday = days.nth(1)
  const mondayDinner = monday.getByRole('button', { name: /dinner$/ })
  const tuesdayLunch = tuesday.getByRole('button', { name: /lunch$/ })

  // Tap the pooled item, then tap a slot. (The drag path hits the same route;
  // Playwright's native-DnD support is too unreliable to assert on.)
  await pool.getByRole('button', { name: `Select ${recipe}` }).click()
  await mondayDinner.click()
  await expect(mondayDinner).toContainText(recipe)

  // A second item lands under the first, in the order it was added.
  await pool.getByRole('button', { name: `Select ${manual}` }).click()
  await mondayDinner.click()
  await expect(mondayDinner.getByRole('listitem')).toHaveText([
    new RegExp(recipe),
    new RegExp(manual),
  ])

  // One pooled item can fill as many slots as the cook wants: assigning does
  // not consume it.
  await pool.getByRole('button', { name: `Select ${manual}` }).click()
  await tuesdayLunch.click()
  await expect(tuesdayLunch).toContainText(manual)
  await expect(pool.getByText(manual)).toBeVisible()

  // Unassigning one entry leaves its neighbour alone.
  await mondayDinner.getByRole('button', { name: `Remove ${manual}` }).click()
  await expect(mondayDinner).not.toContainText(manual)
  await expect(mondayDinner).toContainText(recipe)

  // Clearing a day is armed then confirmed, and stops at that day.
  await monday.getByRole('button', { name: 'clear' }).click()
  await monday.getByRole('button', { name: /^Clear / }).click()
  await expect(mondayDinner).not.toContainText(recipe)
  await expect(tuesdayLunch).toContainText(manual)

  // Clearing the whole window empties every slot but keeps the pool.
  await page.getByRole('button', { name: 'Clear all planned days' }).click()
  await page.getByRole('button', { name: /^Clear \d+ days$/ }).click()
  await expect(tuesdayLunch).not.toContainText(manual)
  await expect(pool.getByText(recipe)).toBeVisible()
  await expect(pool.getByText(manual)).toBeVisible()

  // A Hungryroot export pastes in: preview first, then commit.
  await week.getByLabel('Paste Hungryroot export').fill(EXPORT)
  await week.getByRole('button', { name: 'Preview' }).click()
  await expect(week.getByText('3 items from the bundles route: 1 recipes, 1 meals, 1 groceries.')).toBeVisible()
  await week.getByRole('button', { name: 'Add to this week' }).click()

  // Groceries are not plannable: they are what the week is cooked from, so
  // they carry no drag handle and no selector.
  const grocery = pool.getByRole('listitem').filter({ hasText: 'Blueberries' })
  await expect(grocery).toBeVisible()
  await expect(grocery.getByRole('button', { name: /^Select / })).toHaveCount(0)
})

test('names the weeks around today', async ({ page }) => {
  // A fixed window so the labels are checked against real arithmetic rather
  // than whatever week the suite happens to run in: the page is told where
  // to start, and "today" is still the machine's.
  await page.goto('/plan')
  const headings = page.getByRole('heading', { level: 2 })

  // The default window is the current week alone.
  await expect(headings.first()).toContainText('This week')
  await expect(headings).toHaveCount(1)

  // Stepping moves the window, and the date field with it.
  await page.getByRole('link', { name: 'Next week' }).click()
  await expect(headings).toHaveCount(1)
  await expect(headings.first()).toContainText('Next week')
  await expect(page.getByLabel('From')).toHaveValue(new URL(page.url()).searchParams.get('from')!)
  await page.getByRole('link', { name: 'Previous week' }).click()
  await expect(headings.first()).toContainText('This week')
  await page.getByRole('link', { name: 'Previous week' }).click()
  await expect(headings.first()).toContainText('Last week')

  // Far enough out the date carries it alone: with four weeks on screen the
  // fourth is two weeks ahead, where the phrase stops being easier to place
  // than "Week of ...".
  await page.goto('/plan?weeks=4')
  const four = await page.getByRole('heading', { level: 2 }).allTextContents()
  expect(four).toHaveLength(4)
  expect(four[0]).toContain('This week')
  expect(four[1]).toContain('Next week')
  expect(four[2]).not.toMatch(/week$/i)
  expect(four[3]).not.toMatch(/week$/i)
})

test('prints each week as a grid of its own, without the controls', async ({ page, request }) => {
  const dish = `Printed ragu ${Date.now()}`
  const from = '2031-06-02'
  const item = await (
    await request.post('/api/plan/items', {
      data: { weekStart: from, name: dish, kind: 'manual', source: 'manual', servings: 2 },
    })
  ).json()
  await request.post('/api/plan/slots', { data: { itemId: item.id, date: '2031-06-04', meal: 'dinner' } })

  await page.goto(`/plan?from=${from}&weeks=2`)
  await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)

  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('table')).toHaveCount(2)
  await expect(page.getByRole('row', { name: /^Wednesday/ }).first()).toContainText(dish)
  await expect(page.getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('navigation')).toHaveCount(0)
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(2)

  await request.delete(`/api/plan/items/${item.id}`)
})
