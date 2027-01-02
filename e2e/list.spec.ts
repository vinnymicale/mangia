import { test, expect, type APIRequestContext, type Locator, type Page } from './test'
import { emptyList } from './empty-list'

// The e2e database persists across runs, so each test seeds uniquely-titled
// recipes. The list itself is shared, so each test starts by emptying it.
async function seed(request: APIRequestContext, suffix: string) {
  const make = async (title: string, ingredients: object[]) => {
    const response = await request.post('/api/recipes', {
      data: { title: `${title} ${suffix}`, instructions: 'Mix and fry.', ingredients, tags: [suffix] },
    })
    return (await response.json()).id as string
  }
  return [
    await make('Pancakes', [
      { quantity: 2, unit: 'cup', ingredient: `flour ${suffix}`, rawText: '2 cups flour' },
      { quantity: 1, unit: 'cup', ingredient: `milk ${suffix}`, rawText: '1 cup milk' },
    ]),
    await make('Waffles', [
      { quantity: 4, unit: 'tablespoon', ingredient: `flour ${suffix}`, rawText: '4 tbsp flour' },
    ]),
  ]
}

test.beforeEach(({ request }) => emptyList(request))

const line = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name })
const add = async (page: Page, name: string) => {
  await page.getByLabel('Add an item').fill(name)
  await page.getByLabel('Add an item').press('Enter')
  await expect(line(page, name)).toBeVisible()
}

test('finds recipes and merges what they need onto the list', async ({ page, request }) => {
  const id = `merge-${Date.now()}`
  await seed(request, id)
  await page.goto('/list')
  await expect(page.getByText('The list is empty.')).toBeVisible()

  // Found by name, then by ingredient.
  const search = page.getByLabel('Search recipes to add')
  await search.fill(`pancakes ${id}`)
  await expect(page.getByRole('list', { name: 'Recipes', exact: true }).getByRole('listitem')).toHaveCount(1)
  await page.getByRole('button', { name: `Add Pancakes ${id} to the shopping list` }).click()
  // The first recipe on the list sets the unit, so it has to land first.
  await expect(page.getByRole('link', { name: `Pancakes ${id} is on the shopping list` })).toBeVisible()
  await search.fill(`flour ${id}`)
  await page.getByRole('button', { name: `Add Waffles ${id} to the shopping list` }).click()

  // 2 cups + 4 tbsp = 2.25 cups, attributed to both recipes.
  const items = page.getByRole('list', { name: 'Items' })
  const merged = items.getByRole('listitem').filter({ hasText: `flour ${id}` })
  await expect(merged).toContainText('2.25 cup')
  await expect(merged).toContainText(`Pancakes ${id}, Waffles ${id}`)

  // Taking one off leaves the other's share.
  await page.getByRole('button', { name: `Take Pancakes ${id} off the list` }).click()
  await expect(merged).toContainText('0.25 cup')
  await expect(items.getByRole('listitem')).toHaveCount(1)
  await search.fill('zzz nothing')
  await expect(page.getByText('No recipe matches that.')).toBeVisible()
})

test('crosses off, stays put, and clears', async ({ page }) => {
  await page.goto('/list')
  for (const name of ['Foil', 'Milk jug', 'Twine']) await add(page, name)
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok())
  await line(page, 'Foil').getByRole('checkbox').check()
  await saved
  await expect(page.getByRole('status')).toHaveText('1 of 3 in the basket')

  await page.reload()
  const items = page.getByRole('list', { name: 'Items' }).getByRole('listitem')
  await expect(items).toHaveText(['Foil', 'Milk jug', 'Twine'])
  await expect(items.first().getByRole('checkbox')).toBeChecked()
  await expect(items.first().getByText('Foil')).toHaveCSS('text-decoration-line', 'line-through')
  await expect(items.nth(1).getByText('Milk jug')).toHaveCSS('text-decoration-line', 'none')

  await page.getByRole('button', { name: 'Clear 1 checked' }).click()
  await expect(items).toHaveText(['Milk jug', 'Twine'])
  await page.reload()
  await expect(items).toHaveText(['Milk jug', 'Twine'])
})

test('groups by aisle, and exports whichever order is showing', async ({ page }) => {
  await page.goto('/list')
  for (const name of ['Paper towels', 'Oat milk', 'Red apples', 'Whole milk', 'Bought bread']) await add(page, name)
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok())
  await line(page, 'Bought bread').getByRole('checkbox').check()
  await saved

  // As added is what it opens on, and what it prints.
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('link', { name: 'Export without snacks' }).click()
  await expect(page).toHaveURL(/\/list\/print$/)
  const printed = page.getByRole('article').getByRole('listitem')
  await expect(printed).toHaveText(['Paper towels', 'Oat milk', 'Red apples', 'Whole milk'])
  await expect(page.getByText('1 already checked off')).toBeVisible()
  await page.getByRole('link', { name: 'Shopping list' }).click()

  await page.getByRole('button', { name: 'By aisle' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'By aisle' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('region', { name: 'Dairy & Eggs' }).getByRole('listitem')).toHaveText(['Oat milk', 'Whole milk'])

  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('link', { name: 'Export without snacks' }).click()
  await expect(page).toHaveURL(/view=aisle/)
  await expect(page.getByRole('article').getByRole('heading', { level: 2 })).toHaveText(['Produce', 'Dairy & Eggs', 'Household', 'Snacks'])
  await expect(printed).toHaveText(['Red apples', 'Oat milk', 'Whole milk', 'Paper towels'])

  // On paper there is only the list.
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('button', { name: 'Print' })).toBeHidden()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden()
  await expect(printed.first()).toBeVisible()
})

test('shows a few recipes until asked for more, and filters by tag', async ({ page, request }) => {
  const id = `few-${Date.now()}`
  for (let i = 0; i < 5; i += 1) await seed(request, `${id}-${i}`)
  await page.goto('/list')
  const rows = page.getByRole('list', { name: 'Recipes', exact: true }).getByRole('listitem')
  await expect(rows).toHaveCount(8)
  await page.getByRole('button', { name: /^Show more/ }).click()
  await expect.poll(() => rows.count()).toBeGreaterThan(8)
  await page.getByLabel('Tag', { exact: true }).selectOption(`${id}-3`)
  await expect(rows).toHaveCount(2)
})

test('adds a recipe from its card and from its page, in one tap', async ({ page, request }) => {
  const id = `addto-${Date.now()}`
  const [, waffles] = await seed(request, id)

  await page.goto(`/?tag=${id}`)
  await page.getByRole('button', { name: `Add Pancakes ${id} to the shopping list` }).click()
  await expect(page.getByRole('link', { name: `Pancakes ${id} is on the shopping list` })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`tag=${id}`))

  await page.goto(`/recipes/${waffles}`)
  await page.getByRole('button', { name: 'Add to list' }).click()
  await page.getByRole('link', { name: 'On the list' }).click()
  await expect(page).toHaveURL(/\/list$/)
  await expect(line(page, `flour ${id}`)).toContainText('2.25 cup')
})

test('a line cleared from another phone goes quietly when it is checked', async ({ page, request }) => {
  await page.goto('/list')
  for (const name of ['Foil', 'Twine']) await add(page, name)
  await emptyList(request)
  await line(page, 'Foil').getByRole('checkbox').click()
  await expect(page.getByText('The list is empty.')).toBeVisible()
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
})

test('a tick made while the page is refreshing stays', async ({ page }) => {
  await page.goto('/list')
  for (const name of ['Foil', 'Twine']) await add(page, name)
  await page.reload()

  // Reads the list as it is now, but delivers it only after the tick is saved.
  let deliver = () => {}
  const held = new Promise<void>((resolve) => { deliver = resolve })
  let read = () => {}
  const stale = new Promise<void>((resolve) => { read = resolve })
  await page.route(/\/list\?.*_rsc=/, async (route) => {
    const response = await route.fetch()
    read()
    await held
    await route.fulfill({ response })
  })
  let asked = false
  void stale.then(() => { asked = true })
  // Asked again until it is heard: the page may not be listening straight after loading.
  await expect(async () => {
    if (!asked) await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await page.waitForTimeout(200)
    expect(asked).toBe(true)
  }).toPass()
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok())
  const box = line(page, 'Foil').getByRole('checkbox')
  await box.check()
  await saved
  const delivered = page.waitForResponse(/\/list\?.*_rsc=/)
  deliver()
  await (await delivered).finished()
  await page.waitForTimeout(300)
  await expect(box).toBeChecked()
})

test('an old list address leads to the list', async ({ page }) => {
  await page.goto('/lists/some-old-id')
  await expect(page).toHaveURL(/\/list$/)
})

test('makes a recipe twice from beside "On the list"', async ({ page, request }) => {
  const id = `twice-${Date.now()}`
  const [pancakes] = await seed(request, id)
  await page.goto(`/recipes/${pancakes}`)
  await page.getByRole('button', { name: 'Add to list' }).click()
  const times = page.getByRole('group', { name: `Times to make Pancakes ${id}` })
  await expect(times).toHaveText('1×')
  await expect(times.getByRole('button', { name: /fewer/ })).toBeDisabled()
  const more = times.getByRole('button', { name: /one more/ })
  const saved = (count: number) =>
    page.waitForResponse((r) => r.request().method() === 'PATCH' && r.request().postDataJSON().times === count)
  const three = saved(3)
  await more.click()
  await more.click()
  await expect(times).toHaveText('3×')
  await three
  const two = saved(2)
  await times.getByRole('button', { name: /fewer/ }).click()
  await two
  await expect(times).toHaveText('2×')

  await page.goto('/list')
  await expect(line(page, `flour ${id}`)).toContainText('4 cup')
  await expect(page.getByRole('list', { name: 'Recipes on the list' })).toContainText('×2')
  // Seen from a card as well.
  await page.goto(`/?tag=${id}`)
  await expect(times).toHaveText('2×')
})

test('clears the whole list, once sure', async ({ page }) => {
  await page.goto('/list')
  for (const name of ['Foil', 'Twine']) await add(page, name)
  await page.getByRole('button', { name: 'Clear list' }).click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(line(page, 'Foil')).toBeVisible()
  await page.getByRole('button', { name: 'Clear list' }).click()
  await page.getByRole('button', { name: 'Remove all 2 items' }).click()
  await expect(page.getByText('The list is empty.')).toBeVisible()
  await page.reload()
  await expect(page.getByText('The list is empty.')).toBeVisible()
})

/** Drags a row's handle to the upper or lower part of whatever `to` finds once the drag is on. */
async function dragTo(page: Page, name: string, to: Locator, part: 'top' | 'bottom') {
  const handle = page.getByRole('button', { name: `Move ${name}`, exact: true })
  // Pressed near the edge, the page scrolls by itself and `to` is not where it was measured.
  await handle.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  const from = (await handle.boundingBox())!
  const x = from.x + from.width / 2
  await page.mouse.move(x, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, from.y + from.height / 2 + 10)
  await expect(to).toBeVisible()
  // Clear of the edges, where the page scrolls by itself.
  await to.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  const box = (await to.boundingBox())!
  await page.mouse.move(x, part === 'top' ? box.y + 3 : box.y + box.height - 3, { steps: 5 })
  await page.waitForTimeout(100)
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/list/order') && r.ok())
  await page.mouse.up()
  await saved
}

test('drags lines up and down, and the order stays', async ({ page }) => {
  await page.goto('/list')
  for (const name of ['Foil', 'Twine', 'Tape']) await add(page, name)
  const items = page.getByRole('list', { name: 'Items' }).getByRole('listitem')
  await dragTo(page, 'Tape', line(page, 'Foil'), 'top')
  await expect(items).toHaveText(['Tape', 'Foil', 'Twine'])
  await dragTo(page, 'Tape', line(page, 'Foil'), 'bottom')
  await expect(items).toHaveText(['Foil', 'Tape', 'Twine'])
  // The handle alone moves it; nothing was ticked.
  await expect(page.getByRole('status')).toHaveText('0 of 3 in the basket')
  await page.reload()
  await expect(items).toHaveText(['Foil', 'Tape', 'Twine'])
})

test('drags a line to another aisle, even an empty one, and it is remembered', async ({ page, request }) => {
  const odd = `Gadget ${Date.now()}`
  await page.goto('/list?view=aisle')
  for (const name of ['Red apples', odd, 'Whole milk', 'Oat milk']) await add(page, name)
  const aisle = (name: string) => page.getByRole('region', { name, exact: true })
  await expect(aisle('Other').getByRole('listitem')).toHaveText([odd])

  await dragTo(page, odd, line(page, 'Whole milk'), 'bottom')
  await expect(aisle('Dairy & Eggs').getByRole('listitem')).toHaveText(['Whole milk', odd, 'Oat milk'])
  await expect(aisle('Other')).toHaveCount(0)
  await dragTo(page, odd, aisle('Frozen'), 'bottom')
  await expect(aisle('Frozen').getByRole('listitem')).toHaveText([odd])
  await page.reload()
  await expect(aisle('Frozen').getByRole('listitem')).toHaveText([odd])

  // The order as added is its own.
  await page.getByRole('button', { name: 'As added' }).click()
  await expect(page.getByRole('list', { name: 'Items' }).getByRole('listitem'))
    .toHaveText(['Red apples', odd, 'Whole milk', 'Oat milk'])

  await emptyList(request)
  await page.goto('/list?view=aisle')
  await add(page, odd)
  await expect(aisle('Frozen').getByRole('listitem')).toHaveText([odd])
})

test('a row stays under the pointer as empty aisles appear', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1100 })
  await page.goto('/list?view=aisle')
  for (const name of ['Paper towels', 'Red apples']) await add(page, name)
  const handle = page.getByRole('button', { name: 'Move Paper towels' })
  const before = (await handle.boundingBox())!
  await page.mouse.move(before.x + 20, before.y + 15)
  await page.mouse.down()
  await page.mouse.move(before.x + 20, before.y + 8, { steps: 3 })
  await expect(page.getByRole('region', { name: 'Frozen' })).toBeVisible()
  expect(Math.abs((await handle.boundingBox())!.y - before.y)).toBeLessThan(3)
  // Escape calls it off.
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(page.getByRole('region', { name: 'Frozen' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Household' }).getByRole('listitem')).toHaveText(['Paper towels'])
})

test('moves a line with the arrow keys, on into the next aisle', async ({ page }) => {
  await page.goto('/list?view=aisle')
  for (const name of ['Whole milk', 'Oat milk']) await add(page, name)
  const handle = page.getByRole('button', { name: 'Move Whole milk' })
  const first = page.waitForResponse((r) => r.url().endsWith('/api/list/order') && r.ok())
  await handle.press('ArrowDown')
  await first
  const dairy = page.getByRole('region', { name: 'Dairy & Eggs' }).getByRole('listitem')
  await expect(dairy).toHaveText(['Oat milk', 'Whole milk'])
  await expect(handle).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('region', { name: 'Bakery' }).getByRole('listitem')).toHaveText(['Whole milk'])
  await expect(handle).toBeFocused()
  // Remembered from now on, so wait for the milk to be back where it belongs.
  const back = page.waitForResponse((r) =>
    r.url().endsWith('/api/list/order') && r.request().postDataJSON().aisle === 'Dairy & Eggs' && r.ok())
  await page.keyboard.press('ArrowUp')
  await back
  await expect(dairy).toHaveText(['Oat milk', 'Whole milk'])
})

test('sends the list’s recipes to a week on Plan, to be put on a day', async ({ page, request }) => {
  const id = `send-${Date.now()}`
  const [pancakes, waffles] = await seed(request, id)
  await page.goto('/list')
  await add(page, `Foil ${id}`)
  // Only recipes can be planned, so a typed line alone offers nothing.
  await expect(page.getByRole('button', { name: 'Send to Plan' })).toHaveCount(0)
  for (const recipeId of [pancakes, waffles]) {
    expect((await request.post('/api/list/recipes', { data: { recipeId } })).ok()).toBe(true)
  }
  await page.reload()

  await page.getByRole('button', { name: 'Send to Plan' }).click()
  const panel = page.getByRole('region', { name: 'Send to Plan' })
  await panel.getByRole('button', { name: /^Week/ }).click()
  await panel.getByRole('listbox').getByRole('option', { name: /^Next week/ }).click()
  await panel.getByLabel(`Waffles ${id}`).uncheck()
  await panel.getByRole('button', { name: 'Send 1 recipe', exact: true }).click()

  // The chosen week comes first, and the recipe goes onto a day as any other does.
  await expect(page).toHaveURL(/\/plan\?from=/)
  const week = page.getByRole('region', { name: /^Week of/ }).first()
  await expect(week.getByRole('heading', { level: 2 })).toContainText('Next week')
  await expect(week.getByText(`Waffles ${id}`)).toHaveCount(0)
  await week.getByRole('button', { name: `Select Pancakes ${id}` }).click()
  const dinner = week.getByRole('group', { name: /^Mon/ }).getByRole('button', { name: /dinner$/ })
  await dinner.click()
  await expect(dinner).toContainText(`Pancakes ${id}`)

  // Back on the list, the one already planned is not offered twice.
  await page.goto('/list')
  await page.getByRole('button', { name: 'Send to Plan' }).click()
  await expect(panel.getByLabel(`Pancakes ${id}`)).not.toBeChecked()
  await expect(panel.getByLabel(`Waffles ${id}`)).toBeChecked()
  if (process.env.SHOT) {
    await page.screenshot({ path: `${process.env.SHOT}/send-wide.png` })
    await page.setViewportSize({ width: 390, height: 900 })
    await page.screenshot({ path: `${process.env.SHOT}/send-phone.png` })
  }
})

test('asks about snacks before exporting, and prints them in a section of their own', async ({ page, request }) => {
  const name = `Nuts ${Date.now()}`
  const response = await request.post('/api/plan/quick-adds', {
    data: { name, kcal: 180, protein: 5, carbs: 4, fat: 17, fiber: 2, autoMeals: ['snack'], buy: 'walnuts' },
  })
  expect(response.status()).toBe(201)
  await page.goto('/list')
  await add(page, 'Red apples')
  await page.getByRole('button', { name: 'Export' }).click()
  const dialog = page.getByRole('dialog', { name: 'Any snacks to add?' })
  await expect(dialog.getByText('There are none on the list yet.')).toBeVisible()
  const box = dialog.getByRole('searchbox', { name: 'Find or type a snack' })
  await box.fill(name)
  await dialog.getByRole('button', { name: `Add ${name}` }).click()
  await expect(dialog.getByText('On the list: walnuts.')).toBeVisible()
  await box.fill('Beef jerky')
  await dialog.getByRole('button', { name: 'Add as typed' }).click()
  await expect(dialog.getByText('On the list: walnuts, Beef jerky.')).toBeVisible()
  await dialog.getByRole('link', { name: 'Continue to export' }).click()
  const snacks = page.getByRole('article').locator('section').filter({ hasText: 'Snacks' })
  await expect(snacks.getByRole('listitem')).toHaveText(['1 serving walnuts', 'Beef jerky'])
  await expect(page.getByRole('article').getByRole('listitem').first()).toHaveText('Red apples')
})
