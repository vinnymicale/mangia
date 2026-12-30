import { test as base } from '@playwright/test'

export { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test'

/**
 * A page is only ready once its scripts have run. Before that it shows its
 * content but nothing listens, and on a slow machine a click is simply lost.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    const { goto, reload } = page
    page.goto = async (...args) => {
      const response = await goto.apply(page, args)
      await page.waitForLoadState('networkidle')
      return response
    }
    page.reload = async (...args) => {
      const response = await reload.apply(page, args)
      await page.waitForLoadState('networkidle')
      return response
    }
    await use(page)
  },
})
