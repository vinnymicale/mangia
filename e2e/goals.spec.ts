import { expect, test } from './test'

// Far enough ahead that no other spec plans it. The e2e database persists
// across a run, so names are unique and the household is put back afterwards.
const WEEK = '2031-03-03'
const LEFTOVERS_WEEK = '2031-03-10'

test('sets goals, generates a week, and trades one pick for leftovers', async ({ page, request }) => {
  // Many pages, each compiled the first time it is opened.
  test.slow()
  const stamp = Date.now()
  const person = `Goals ${stamp}`
  const { id: memberId } = await (
    await request.post('/api/household', { data: { name: person } })
  ).json()
  const dishes: { id: string; title: string }[] = []
  for (let i = 0; i < 6; i++) {
    const title = `Goal dish ${i} ${stamp}`
    const response = await request.post('/api/recipes', {
      data: {
        title, instructions: 'Cook.', servings: 2, tags: [],
        ingredients: [{ quantity: 1, unit: 'cup', ingredient: `goal rice ${stamp}`, note: null, rawText: '1 cup rice', confidence: 'high' }],
      },
    })
    expect(response.ok(), await response.text()).toBe(true)
    dishes.push({ id: (await response.json()).id, title })
  }

  try {
    await page.goto('/settings')
    await page.getByRole('button', { name: `Set goals for ${person}` }).click()
    const household = page.getByRole('region', { name: 'Household' })
    await household.getByLabel('Calories').fill('2400')
    await household.getByLabel('Protein (g)').fill('180')
    await household.getByRole('button', { name: 'Save goals' }).click()
    await expect(household.getByText('Daily goals: 2,400 kcal · 180 g protein')).toBeVisible()

    await page.goto(`/list/shop?week=${WEEK}`)
    const week = page.getByRole('complementary', { name: 'Your week' })
    const goals = page.getByRole('switch', { name: 'Match macro goals' })
    await expect(goals).toBeChecked()
    await goals.click()
    await expect(goals).not.toBeChecked()
    await expect(goals).toBeEnabled()
    await page.reload()
    await expect(goals).not.toBeChecked()
    await goals.click()
    await expect(goals).toBeChecked()
    await expect(goals).toBeEnabled()
    const stampShake = `Morning shake ${stamp}`
    const morning = await request.post('/api/plan/quick-adds', {
      data: { name: stampShake, kcal: 200, protein: 40, carbs: 5, fat: 2, fiber: 1, autoMeals: ['breakfast'] },
    })
    await page.reload()
    await page.getByRole('button', { name: 'Generate the week' }).click()
    // First, what is planned already: a shake on all days but Monday, and a night out.
    const dialog = page.getByRole('dialog', { name: 'Plan the week' })
    const box = dialog.getByRole('searchbox', { name: 'Add something planned' })
    await box.fill(stampShake)
    await dialog.getByRole('list', { name: 'Found' }).getByRole('button', { name: stampShake }).click()
    const shake = dialog.getByRole('listitem', { name: stampShake })
    await expect(shake.getByRole('button', { name: `${person}, every day` })).toHaveAttribute('aria-pressed', 'true')
    await shake.getByRole('button', { name: `${person}, Monday` }).click()
    await box.fill('Dinner out')
    await dialog.getByRole('button', { name: 'Add as typed' }).click()
    await expect(dialog.getByRole('button', { name: 'Generate', exact: true })).toBeDisabled()
    await dialog
      .getByRole('listitem', { name: 'Dinner out' })
      .getByRole('button', { name: `${person}, Friday` })
      .click()
    // Then the meals to cook for. The night out is taken; the other dinners are ticked.
    const cell = (name: string) => dialog.getByRole('button', { name, exact: true })
    await expect(cell('Dinner, Friday, planned: Dinner out')).toBeDisabled()
    if ((await cell('Dinner, every day').getAttribute('aria-pressed')) === 'false') await cell('Dinner, every day').click()
    await expect(dialog.getByText('6 meals to generate.')).toBeVisible()
    await cell('Dinner, Saturday').click()
    await cell('Dinner, Sunday').click()
    await cell('Lunch, Tuesday').click()
    await expect(dialog.getByText('5 meals to generate.')).toBeVisible()
    await expect(dialog.getByText('A new one for every meal.')).toBeVisible()
    await cell('One fewer recipe').click()
    await expect(dialog.getByText('1 meal will be leftovers.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Generate', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(week.getByRole('status')).toHaveText('4 recipes picked')
    await expect(week.getByRole('button', { name: /^Swap .* in your week$/ })).toHaveCount(4)
    // They go straight onto days.
    await expect(page.getByText(/^Planned 5 meals/)).toBeVisible()
    await page.getByRole('link', { name: 'See the days' }).click()
    await expect(page).toHaveURL(new RegExp(`/plan\\?from=${WEEK}`))
    const monday = page.locator(`[data-date="${WEEK}"]`)
    await expect(monday.getByRole('button', { name: /^Remove / }).first()).toBeVisible()
    await expect(monday).not.toContainText(stampShake)
    await expect(page.locator('[data-date="2031-03-04"]')).toContainText(stampShake)
    await expect(page.locator('[data-date="2031-03-07"]')).toContainText('Dinner out')
    await page.goto(`/list/shop?week=${WEEK}`)

    // One for another recipe.
    await week.getByRole('button', { name: /^Swap .* in your week$/ }).first().click()
    await page.getByRole('dialog').getByRole('button', { name: /^Swap in/ }).first().click()
    await expect(week.getByRole('status')).toHaveText('4 recipes picked')

    // One that was searched for, by an ingredient, from everything there is.
    const wanted = `Searched ${stamp}`
    await request.post('/api/recipes', {
      data: {
        title: wanted, instructions: 'Cook.', servings: 2, tags: [],
        ingredients: [{ quantity: 1, unit: null, ingredient: `oddment ${stamp}`, rawText: '1 oddment' }],
      },
    })
    await page.reload()
    await week.getByRole('button', { name: /^Swap .* in your week$/ }).first().click()
    const search = page.getByRole('dialog').getByRole('searchbox')
    await search.fill('nothing is called this')
    await expect(page.getByRole('dialog').getByText('No other recipe matches that.')).toBeVisible()
    await search.fill(`oddment ${stamp}`)
    await expect(page.getByRole('dialog').getByRole('button', { name: /^Swap in/ })).toHaveCount(1)
    await page.getByRole('button', { name: `Swap in ${wanted}` }).click()
    await expect(week.getByRole('button', { name: `Swap ${wanted} in your week` })).toBeVisible()
    await expect(week.getByRole('status')).toHaveText('4 recipes picked')
    // The next time it opens, the search is empty again.
    await week.getByRole('button', { name: `Swap ${wanted} in your week` }).click()
    await expect(search).toHaveValue('')
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()

    // One for more of another: a recipe fewer, and as many places filled. Its own
    // week, since what gets generated can include recipes without servings.
    for (const { id, title } of dishes.slice(0, 2)) {
      await request.post('/api/plan/items', {
        data: { weekStart: LEFTOVERS_WEEK, name: title, kind: 'recipe', source: 'mangia', recipeId: id, servings: 2 },
      })
    }
    await page.goto(`/list/shop?week=${LEFTOVERS_WEEK}`)
    await expect(week.getByRole('status')).toHaveText('2 recipes picked')
    await week.getByRole('button', { name: `Swap ${dishes[0].title} in your week` }).click()
    await page.getByRole('dialog').getByRole('button', { name: `Make more ${dishes[1].title}` }).click()
    await expect(week.getByText('Cook once, eat twice')).toBeVisible()
    await expect(week.getByRole('status')).toHaveText('1 recipe picked')
    await week.getByRole('button', { name: `Make ${dishes[1].title} once` }).click()
    await expect(week.getByRole('status')).toHaveText('1 recipe picked')

    // The Plan page compares a day with the goals.
    const quick = await (
      await request.post('/api/plan/quick-adds', {
        data: { name: `Shake ${stamp}`, kcal: 240, protein: 171, carbs: 6, fat: 4, fiber: 0 },
      })
    ).json()
    await request.post('/api/plan/slots', {
      data: { quickAddId: quick.id, date: WEEK, meal: 'breakfast', memberId },
    })
    await page.goto(`/plan?from=${WEEK}&weeks=1`)
    const day = page.getByRole('note', { name: new RegExp(`^Mon .* macros, ${person}`) })
    await expect(day).toContainText('Calories 240 / 2,400')
    await expect(day).toContainText('2,160 left')
    await expect(day).toContainText('Protein 171 / 180 g')
    await expect(day).toContainText('on target')
    await request.delete(`/api/plan/quick-adds/${quick.id}`)
    await request.delete(`/api/plan/quick-adds/${(await morning.json()).id}`)
  } finally {
    await request.delete(`/api/household/${memberId}`)
  }
})
