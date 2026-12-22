import type { APIRequestContext } from '@playwright/test'

/** There is one list and every test shares it, so a test that counts starts here. */
export async function emptyList(request: APIRequestContext) {
  const { items } = await (await request.get('/api/list/items')).json()
  for (const item of items) {
    await request.patch('/api/list/items', { data: { itemId: item.id, checked: true } })
  }
  await request.delete('/api/list/items')
}
