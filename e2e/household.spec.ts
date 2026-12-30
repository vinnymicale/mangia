import { test, expect } from '@playwright/test'

/**
 * Household lanes and servings. The e2e database persists across runs, so
 * every name carries a unique suffix and each test removes the people it adds:
 * a leftover member would add a lane to every later run's Plan page.
 */

/** Adds a person through the Settings panel and returns their name. */
async function addMember(page: import('@playwright/test').Page, name: string) {
  const panel = page.getByRole('region', { name: 'Household' })
  await panel.getByLabel('Name of the person to add').fill(name)
  await panel.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(panel.getByLabel(`Name for ${name}`)).toBeVisible()
}

/**
 * Deletes a pooled item, and with it every slot it filled. The e2e database
 * is shared with the other specs, so a planted card left in a lane is a
 * failure in whichever spec asserts that lane's exact contents next.
 */
async function removeItem(page: import('@playwright/test').Page, name: string) {
  await page.goto('/plan')
  const week = page.getByRole('region', { name: /^Week of/ }).first()
  const remove = week
    .getByRole('list', { name: 'This week' })
    .getByRole('button', { name: `Remove ${name}`, exact: true })
  if ((await remove.count()) === 0) return
  // The pool's Remove is one tap, no confirmation.
  await remove.first().click()
  await expect(remove).toHaveCount(0)
}

async function removeMember(page: import('@playwright/test').Page, name: string) {
  await page.goto('/settings')
  const panel = page.getByRole('region', { name: 'Household' })
  const remove = panel.getByRole('button', { name: `Remove ${name}`, exact: true })
  if ((await remove.count()) === 0) return
  await remove.click()
  await panel.getByRole('button', { name: `Remove ${name}` }).last().click()
  await expect(panel.getByLabel(`Name for ${name}`)).toHaveCount(0)
}

test('adds a household, plans a lane each, and spends the servings', async ({ page }) => {
  const id = `hh-${Date.now()}`
  const vinny = `Vinny ${id}`
  const emily = `Emily ${id}`
  const dish = `Fusilli ${id}`

  try {
    // The panel is wired to say what an empty household does, rather than
    // reading as a setup step that has to be completed.
    await page.goto('/settings')
    const panel = page.getByRole('region', { name: 'Household' })
    await expect(panel).toContainText('Everyone you plan meals for')

    await addMember(page, vinny)
    await addMember(page, emily)

    // Two members, so every meal splits into two lanes.
    await page.goto('/plan')
    const week = page.getByRole('region', { name: /^Week of/ }).first()
    const monday = week.getByRole('group', { name: /^Mon/ })

    await expect(monday.getByRole('button', { name: /dinner, Vinny/ })).toBeVisible()
    await expect(monday.getByRole('button', { name: /dinner, Emily/ })).toBeVisible()

    // A two-serving item typed by hand: the stepper defaults to the household
    // size, which is already 2.
    await week.getByLabel('Type a name').fill(dish)
    await expect(week.getByRole('group', { name: 'Servings for the new item' })).toContainText('2')
    await week.getByRole('button', { name: 'Add', exact: true }).click()

    const pool = week.getByRole('list', { name: 'This week' })
    const row = pool.getByRole('listitem').filter({ hasText: dish })
    await expect(row).toContainText('2 of 2 left')

    // Tap-to-assign keeps the selection while a serving remains, so filling
    // both lanes is one tap per person.
    await pool.getByRole('button', { name: `Select ${dish}` }).click()
    await monday.getByRole('button', { name: /dinner, Vinny/ }).click()
    await expect(monday.getByRole('button', { name: /dinner, Vinny/ })).toContainText(dish)
    await expect(row).toContainText('1 of 2 left')

    await monday.getByRole('button', { name: /dinner, Emily/ }).click()
    await expect(monday.getByRole('button', { name: /dinner, Emily/ })).toContainText(dish)

    // Both servings spent: the row reads as done and sorts under the rule.
    await expect(row).toContainText('All planned')
    await expect(row).toHaveAttribute('data-state', 'planned')
    await expect(pool).toContainText('All planned')

    // The tally counts every lane, not every meal: two people over seven days
    // of three meals is 42 places, not 21. The e2e database is shared across
    // runs, so the capacity is what is asserted, not the running total.
    await expect(week).toContainText(/of 42 meals planned/)
  } finally {
    await removeItem(page, dish)
    await removeMember(page, vinny)
    await removeMember(page, emily)
  }
})

test('Escape drops a tap-to-assign selection', async ({ page }) => {
  const id = `esc-${Date.now()}`
  const dish = `Soup ${id}`

  try {
    await page.goto('/plan')
    const week = page.getByRole('region', { name: /^Week of/ }).first()
    await week.getByLabel('Type a name').fill(dish)
    await week.getByRole('button', { name: 'Add', exact: true }).click()

    const pool = week.getByRole('list', { name: 'This week' })
    const row = pool.getByRole('listitem').filter({ hasText: dish })
    const select = pool.getByRole('button', { name: `Select ${dish}` })

    // Selected: the row says so on the name.
    await select.click()
    await expect(select).toHaveClass(/font-semibold/)

    // Escape leaves the mode from anywhere, without planning anything: the
    // serving is still unspent.
    await page.keyboard.press('Escape')
    await expect(select).not.toHaveClass(/font-semibold/)
    await expect(row).toContainText('1 of 1 left')
  } finally {
    await removeItem(page, dish)
  }
})

test('fills a whole meal for everyone in one tap', async ({ page }) => {
  const id = `fill-${Date.now()}`
  const dish = `Tacos ${id}`
  const people = [`Ann ${id}`, `Bob ${id}`, `Cal ${id}`]

  try {
    await page.goto('/settings')
    for (const name of people) await addMember(page, name)

    await page.goto('/plan')
    const week = page.getByRole('region', { name: /^Week of/ }).first()
    const monday = week.getByRole('group', { name: /^Mon/ })

    // Three people, so the typed name starts at three servings.
    await week.getByLabel('Type a name').fill(dish)
    await expect(week.getByRole('group', { name: 'Servings for the new item' })).toContainText('3')
    await week.getByRole('button', { name: 'Add', exact: true }).click()

    const pool = week.getByRole('list', { name: 'This week' })
    const row = pool.getByRole('listitem').filter({ hasText: dish })

    // The fill controls only exist while something is selected.
    await expect(monday.getByRole('button', { name: /^Give everyone/ })).toHaveCount(0)
    await pool.getByRole('button', { name: `Select ${dish}` }).click()

    await monday.getByRole('button', { name: new RegExp(`Give everyone ${dish} for .* dinner`) }).click()

    // One tap, every lane.
    for (const name of people) {
      const lane = monday.getByRole('button', { name: new RegExp(`dinner, ${name}`) })
      await expect(lane).toContainText(dish)
    }
    // All three servings spent, and the selection is gone.
    await expect(row).toContainText('All planned')
    await expect(monday.getByRole('button', { name: /^Give everyone/ })).toHaveCount(0)
  } finally {
    await removeItem(page, dish)
    for (const name of people) await removeMember(page, name)
  }
})

test('drags a household member to a new place in the lane order', async ({ page }) => {
  const id = `drag-${Date.now()}`
  const [a, b, c] = [`Ann ${id}`, `Bob ${id}`, `Cal ${id}`]

  try {
    await page.goto('/settings')
    for (const name of [a, b, c]) await addMember(page, name)

    const panel = page.getByRole('region', { name: 'Household' })
    const rows = panel.getByRole('listitem')
    async function order() {
      const all = await rows.all()
      return Promise.all(all.map((r) => r.getByRole('textbox', { name: /^Name for / }).inputValue()))
    }
    expect(await order()).toEqual([a, b, c])

    /*
      Real DragEvents, not page.mouse or dragTo: Chromium does not synthesise
      HTML5 drag-and-drop from synthetic mouse input, so a mouse-driven test
      would pass against a panel that does nothing. The same reason
      plan.spec.ts tests the tap path rather than the drag.
    */
    await page.evaluate(() => {
      const items = [...document.querySelectorAll('#household li')] as HTMLElement[]
      const dataTransfer = new DataTransfer()
      const fire = (type: string, el: HTMLElement, clientY?: number) =>
        el.dispatchEvent(
          new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientY }),
        )
      const last = items[2].getBoundingClientRect()
      // Below the midpoint of the last row: the gap after it.
      fire('dragstart', items[0])
      fire('dragover', items[2], last.top + last.height - 2)
      fire('drop', items[2], last.top + last.height - 2)
    })

    await expect.poll(async () => (await order()).join(',')).toBe([b, c, a].join(','))

    // Stored, not just on screen.
    await page.reload()
    expect(await order()).toEqual([b, c, a])
  } finally {
    for (const name of [a, b, c]) await removeMember(page, name)
  }
})

test('removing a person names the cost and takes their meals with them', async ({ page }) => {
  const id = `rm-${Date.now()}`
  const nonna = `Nonna ${id}`
  const dish = `Ragu ${id}`

  try {
    await page.goto('/settings')
    await addMember(page, nonna)

    await page.goto('/plan')
    const week = page.getByRole('region', { name: /^Week of/ }).first()
    const monday = week.getByRole('group', { name: /^Mon/ })
    await week.getByLabel('Type a name').fill(dish)
    await week.getByRole('button', { name: 'Add', exact: true }).click()

    const pool = week.getByRole('list', { name: 'This week' })
    await pool.getByRole('button', { name: `Select ${dish}` }).click()
    await monday.getByRole('button', { name: /dinner, Nonna/ }).click()
    await expect(monday.getByRole('button', { name: /dinner, Nonna/ })).toContainText(dish)

    // The confirmation says what goes, counted, rather than asking "are you
    // sure" about something the cook cannot see from Settings.
    await page.goto('/settings')
    const panel = page.getByRole('region', { name: 'Household' })
    await panel.getByRole('button', { name: `Remove ${nonna}`, exact: true }).click()
    await expect(panel).toContainText('1 planned meal comes off the calendar')
    await panel.getByRole('button', { name: `Remove ${nonna}` }).last().click()
    await expect(panel.getByLabel(`Name for ${nonna}`)).toHaveCount(0)

    // Their lane and their card are both gone, and the serving is free again.
    await page.goto('/plan')
    const after = page.getByRole('region', { name: /^Week of/ }).first()
    await expect(after.getByRole('button', { name: /dinner, Nonna/ })).toHaveCount(0)
    await expect(after.getByRole('list', { name: 'This week' })).toContainText(dish)
  } finally {
    await removeItem(page, dish)
    await removeMember(page, nonna)
  }
})

test('a meal planned before anyone was added waits in the unassigned lane', async ({ page }) => {
  const id = `un-${Date.now()}`
  const dish = `Chili ${id}`
  const member = `Pat ${id}`

  try {
    // Planned with no household at all: the slot belongs to nobody, which is
    // what every slot looked like before lanes existed.
    await page.goto('/plan')
    const week = page.getByRole('region', { name: /^Week of/ }).first()
    await week.getByLabel('Type a name').fill(dish)
    await week.getByRole('button', { name: 'Add', exact: true }).click()

    const pool = week.getByRole('list', { name: 'This week' })
    const monday = week.getByRole('group', { name: /^Mon/ })
    await pool.getByRole('button', { name: `Select ${dish}` }).click()
    // With no members there is one unlabelled lane per meal.
    await monday.getByRole('button', { name: /dinner$/ }).click()
    await expect(monday.getByRole('button', { name: /dinner$/ })).toContainText(dish)

    // Someone joins: the orphaned slot surfaces in its own lane rather than
    // vanishing into a person's.
    await page.goto('/settings')
    await addMember(page, member)

    await page.goto('/plan')
    const after = page.getByRole('region', { name: /^Week of/ }).first()
    const mondayAfter = after.getByRole('group', { name: /^Mon/ })
    await expect(mondayAfter).toContainText('Unassigned')
    const unassigned = mondayAfter.getByRole('button', { name: /dinner$/ })
    await expect(unassigned).toContainText(dish)
    // And the person's own lane is there, empty.
    await expect(mondayAfter.getByRole('button', { name: /dinner, Pat/ })).toBeVisible()
  } finally {
    await removeItem(page, dish)
    await removeMember(page, member)
  }
})

test('gives someone a color of their own, and a bigger portion', async ({ page, request }) => {
  const id = `col-${Date.now()}`
  const WEEK = '2031-04-07'
  const person = await (await request.post('/api/household', { data: { name: `Kit ${id}` } })).json()
  try {
    await page.goto('/settings')
    const picker = page.getByLabel(`Color for Kit ${id}`, { exact: true })
    const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok())
    // Before the page has started up, nothing is listening for a choice.
    await page.waitForLoadState('networkidle')
    // Ends with a "change", as when the browser's picker closes.
    await picker.fill('#7a1fa2')
    await saved
    await page.reload()
    await expect(picker).toHaveValue('#7a1fa2')

    const recipe = await (
      await request.post('/api/recipes', {
        data: { title: `Stew ${id}`, instructions: 'Cook.', servings: 2, tags: [], ingredients: [] },
      })
    ).json()
    const item = await (
      await request.post('/api/plan/items', {
        data: {
          weekStart: WEEK, name: `Stew ${id}`, kind: 'recipe', source: 'mangia', recipeId: recipe.id, servings: 2,
        },
      })
    ).json()
    await request.post('/api/plan/slots', {
      data: { itemId: item.id, date: WEEK, meal: 'dinner', memberId: person.id },
    })
    await page.goto(`/plan?from=${WEEK}&weeks=1`)
    const day = page.locator(`[data-date="${WEEK}"]`)
    await expect(day.locator('span[style*="#7a1fa2"], span[style*="rgb(122, 31, 162)"]').first()).toBeAttached()
    const row = page.getByRole('list', { name: 'This week' }).getByRole('listitem').filter({ hasText: id })
    await expect(row).toContainText('1 of 2 left')
    await day.getByRole('combobox', { name: `Servings of Stew ${id}` }).selectOption('2.25')
    // More than the recipe makes, so more of it is made.
    await expect(row).toContainText('0.75 of 3 left')
  } finally {
    await request.delete(`/api/household/${person.id}`)
  }
})
