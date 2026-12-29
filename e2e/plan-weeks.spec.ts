import { test, expect, type Page } from '@playwright/test'

// The e2e database outlives a run, so every name carries a unique suffix and
// what is planned is taken off again.

const DAY = 86_400_000
const iso = (date: Date) => date.toISOString().slice(0, 10)

/** Monday, `weeks` from this one, as the app reckons weeks. */
function monday(weeks: number): string {
  const now = new Date()
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  return iso(new Date(start - ((now.getUTCDay() + 6) % 7) * DAY + weeks * 7 * DAY))
}

const thisWeek = (page: Page) => page.getByRole('region', { name: /^Week of/ }).first()

test('names a past week as a favorite, finds it, and copies it with its days', async ({ page, request }) => {
  const id = `past-${Date.now()}`
  const dish = `Ragu ${id}`
  const other = `Chili ${id}`
  const from = monday(-3)
  const made: string[] = []
  for (const name of [dish, other]) {
    const response = await request.post('/api/plan/items', {
      data: { weekStart: from, name, kind: 'manual', source: 'manual', servings: 2 },
    })
    made.push((await response.json()).id)
  }
  await request.post('/api/plan/slots', { data: { itemId: made[0], date: from, meal: 'lunch' } })

  await page.goto(`/plan?from=${from}&weeks=1`)
  const old = thisWeek(page)
  await old.getByRole('button', { name: /^(Name week of|Rename)/ }).click()
  await old.getByLabel(/^Name for week of/).fill(`Easy ${id}`)
  await old.getByRole('button', { name: 'Save name' }).click()
  await expect(old.getByRole('button', { name: `Rename Easy ${id}` })).toBeVisible()
  const heart = old.getByRole('button', { name: /^Favorite week of/ })
  if ((await heart.getAttribute('aria-pressed')) === 'false') await heart.click()
  await expect(heart).toHaveAttribute('aria-pressed', 'true')

  await page.goto('/plan')
  const panel = page.getByRole('region', { name: 'Past weeks' })
  await panel.getByRole('button', { name: /^Past weeks/ }).click()
  await panel.getByRole('button', { name: 'Favorites' }).click()
  await panel.getByLabel('Search past weeks').fill(dish)
  const row = panel.getByRole('listitem', { name: `Easy ${id}` })
  await row.getByRole('button', { name: new RegExp(`^Easy ${id}`) }).click()
  await row.getByLabel(other).uncheck()
  await row.getByLabel('Recipes and days').check()
  await row.getByRole('button', { name: 'Copy', exact: true }).click()
  await expect(row.getByRole('status')).toHaveText('Copied 1 recipe and 1 meal.')

  const pool = thisWeek(page).getByRole('list', { name: 'This week' })
  await expect(pool.getByText(dish)).toBeVisible()
  await expect(pool.getByText(other)).toHaveCount(0)
  await expect(
    thisWeek(page).getByRole('group', { name: /^Mon/ }).getByRole('button', { name: /lunch$/ }),
  ).toContainText(dish)

  await row.getByRole('button', { name: 'Copy', exact: true }).click()
  await expect(row.getByRole('status')).toHaveText('That week already has all of these.')

  await pool.getByRole('button', { name: `Remove ${dish}` }).click()
  await expect(pool.getByText(dish)).toHaveCount(0)
  for (const itemId of made) await request.delete(`/api/plan/items/${itemId}`)
})

test('puts a quick add on several days and totals each day', async ({ page }) => {
  const shake = `Shake ${Date.now()}`
  await page.goto('/plan')
  const week = thisWeek(page)
  await week.getByRole('button', { name: 'New quick add' }).click()
  await week.getByLabel('Quick add name').fill(shake)
  await week.getByLabel('Calories').fill('160')
  await week.getByLabel('Protein (g)').fill('30')
  await week.getByLabel('Carbs (g)').fill('4')
  await week.getByLabel('Fat (g)').fill('3')
  await week.getByRole('button', { name: 'Save quick add' }).click()

  // It is offered in the week after as well.
  const list = week.getByRole('list', { name: 'Quick adds' })
  const search = page.getByRole('searchbox', { name: 'Search quick adds' })
  await expect(list).toHaveCount(0)
  await search.nth(1).fill(shake)
  await expect(page.getByRole('list', { name: 'Quick adds' }).getByText(shake)).toBeVisible()
  await search.nth(1).fill('nothing like it')
  await expect(page.getByText('No quick add by that name.')).toBeVisible()
  // Opening one week's closes the other's.
  await search.first().fill(shake)
  await expect(list.getByRole('listitem')).toHaveCount(1)

  // One tap to pick it up, then a tap a day.
  await list.getByRole('button', { name: `Select ${shake}` }).click()
  const wed = week.getByRole('group', { name: /^Wed/ })
  const thu = week.getByRole('group', { name: /^Thu/ })
  for (const day of [wed, thu]) {
    await day.getByRole('button', { name: /breakfast$/ }).click()
    await expect(day.getByRole('button', { name: /breakfast$/ })).toContainText(shake)
  }
  await expect(list).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(wed.getByRole('note')).toContainText('≈ 160 kcal · 30 g protein · 4 g carbs · 3 g fat')

  // Gone from the list, still on the days.
  const edit = async () => {
    await search.first().fill(shake)
    await list.getByRole('button', { name: `Edit ${shake}` }).click()
  }
  await edit()
  await week.getByLabel('Staple: leave it off the shopping list').check()
  await week.getByLabel('lunch', { exact: true }).uncheck()
  await week.getByRole('button', { name: 'Save quick add' }).click()
  await expect(week.getByLabel('Quick add name')).toHaveCount(0)
  await edit()
  await expect(week.getByLabel('Staple: leave it off the shopping list')).toBeChecked()
  await expect(week.getByLabel('lunch', { exact: true })).not.toBeChecked()
  await expect(week.getByLabel('dinner', { exact: true })).toBeChecked()
  await week.getByRole('button', { name: `Delete ${shake}` }).click()
  await week.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(week.getByLabel('Quick add name')).toHaveCount(0)
  await expect(thu.getByRole('button', { name: /breakfast$/ })).toContainText(shake)

  for (const day of [wed, thu]) {
    await day.getByRole('button', { name: `Remove ${shake}` }).click()
    await expect(day.getByText(shake)).toHaveCount(0)
  }
})
