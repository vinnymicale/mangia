import { expect, test } from '@playwright/test'

// Far enough ahead that no other spec plans it. The e2e database persists
// across a run, so names are unique and the household is put back afterwards.
const WEEK = '2031-03-03'

test('sets goals, generates a week, and trades one pick for leftovers', async ({ page, request }) => {
  const stamp = Date.now()
  const person = `Goals ${stamp}`
  const { id: memberId } = await (
    await request.post('/api/household', { data: { name: person } })
  ).json()
  for (let i = 0; i < 6; i++) {
    const response = await request.post('/api/recipes', {
      data: {
        title: `Goal dish ${i} ${stamp}`, instructions: 'Cook.', servings: 2, tags: [],
        ingredients: [{ quantity: 1, unit: 'cup', ingredient: `goal rice ${stamp}`, note: null, rawText: '1 cup rice', confidence: 'high' }],
      },
    })
    expect(response.ok(), await response.text()).toBe(true)
  }

  try {
    await page.goto('/settings')
    await page.getByRole('button', { name: `Set goals for ${person}` }).click()
    const household = page.getByRole('region', { name: 'Household' })
    await household.getByLabel('Calories').fill('2400')
    await household.getByLabel('Protein (g)').fill('180')
    await household.getByRole('button', { name: 'Save goals' }).click()
    await expect(household.getByText('Daily goals: 2,400 kcal · 180 g protein')).toBeVisible()

    await request.put(`/api/plan/weeks/${WEEK}/target`, { data: { recipes: 4 } })
    await page.goto(`/list/shop?week=${WEEK}`)
    const week = page.getByRole('complementary', { name: 'Your week' })
    await page.getByRole('button', { name: 'Generate the week' }).click()
    await expect(week.getByRole('status')).toHaveText('4 of 4 picked')
    await expect(week.getByRole('listitem')).toHaveCount(4)

    // One for another recipe.
    await week.getByRole('button', { name: /^Swap .* in your week$/ }).first().click()
    await page.getByRole('dialog').getByRole('button', { name: /^Swap in/ }).first().click()
    await expect(week.getByRole('status')).toHaveText('4 of 4 picked')

    // One for more of another: a recipe fewer, and still a full week.
    await week.getByRole('button', { name: /^Swap .* in your week$/ }).first().click()
    await page.getByRole('dialog').getByRole('button', { name: /^Make more/ }).first().click()
    await expect(week.getByText('Cook once, eat twice')).toBeVisible()
    await expect(week.getByRole('status')).toHaveText('4 of 4 picked')
    await week.getByRole('button', { name: /^Make .* once$/ }).click()
    await expect(week.getByRole('status')).toHaveText('3 of 4 picked')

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
    const day = page.getByRole('note', { name: new RegExp(`macros, ${person}`) })
    await expect(day).toContainText('Calories 240 / 2,400')
    await expect(day).toContainText('2,160 left')
    await expect(day).toContainText('Protein 171 / 180 g')
    await expect(day).toContainText('on target')
    await request.delete(`/api/plan/quick-adds/${quick.id}`)
  } finally {
    await request.delete(`/api/household/${memberId}`)
  }
})
