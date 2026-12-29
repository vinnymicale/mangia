import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { createTestDatabase } from '@/test/setupDb'

const testDb = createTestDatabase()
process.env.DATABASE_URL = testDb.url
afterAll(() => testDb.cleanup())

let db: typeof import('@/lib/db/client').db
beforeAll(async () => {
  ;({ db } = await import('@/lib/db/client'))
})
beforeEach(async () => {
  await db.planItem.deleteMany()
  await db.quickAdd.deleteMany()
})

const send = (method: string, body?: unknown) =>
  new Request('http://x', { method, body: body === undefined ? undefined : JSON.stringify(body) })
const params = <T,>(value: T) => ({ params: Promise.resolve(value) })

it('creates, changes and deletes a quick add', async () => {
  const { POST } = await import('./quick-adds/route')
  const { PUT, DELETE } = await import('./quick-adds/[id]/route')
  for (const bad of [{}, { name: ' ' }, { name: 'Shake', kcal: -1 }]) {
    expect((await POST(send('POST', bad))).status).toBe(400)
  }
  const created = await (await POST(send('POST', { name: 'Shake', protein: 30 }))).json()
  expect(created).toMatchObject({ name: 'Shake', protein: 30, kcal: null })
  expect((await PUT(send('PUT', { name: 'Big shake' }), params({ id: created.id }))).status).toBe(200)
  await DELETE(send('DELETE'), params({ id: created.id }))
  expect((await PUT(send('PUT', { name: 'Shake' }), params({ id: created.id }))).status).toBe(404)
})

it('places a quick add in one meal, or for everyone', async () => {
  const { POST: slot } = await import('./slots/route')
  const { POST: fill } = await import('./slots/fill/route')
  const { id: quickAddId } = await db.quickAdd.create({ data: { name: 'Shake' } })
  const at = { date: '2026-12-29', meal: 'breakfast' }
  expect((await slot(send('POST', { quickAddId, ...at }))).status).toBe(201)
  expect((await fill(send('POST', { quickAddId, ...at, meal: 'lunch' }))).status).toBe(201)
  expect(await db.planSlot.count()).toBe(2)
  // Both, neither, and one that is gone.
  expect((await slot(send('POST', { quickAddId, itemId: 'a', ...at }))).status).toBe(400)
  expect((await slot(send('POST', at))).status).toBe(400)
  expect((await slot(send('POST', { quickAddId: 'gone', ...at }))).status).toBe(400)
})

it('refuses a bad week or an empty change', async () => {
  const { PATCH } = await import('./weeks/[week]/route')
  const { POST } = await import('./weeks/[week]/copy/route')
  expect((await PATCH(send('PATCH', { favorite: true }), params({ week: 'banana' }))).status).toBe(400)
  expect((await PATCH(send('PATCH', {}), params({ week: '2026-12-28' }))).status).toBe(400)
  expect((await PATCH(send('PATCH', { favorite: true }), params({ week: '2026-12-28' }))).status).toBe(200)
  const copy = { to: '2026-12-28', itemIds: ['a'], days: true }
  expect((await POST(send('POST', { ...copy, to: 'banana' }), params({ week: '2026-12-21' }))).status).toBe(400)
  expect((await POST(send('POST', { ...copy, itemIds: [] }), params({ week: '2026-12-21' }))).status).toBe(400)
  expect((await POST(send('POST', copy), params({ week: '2026-12-21' }))).status).toBe(200)
})

it('checks what the week and pick routes are sent', async () => {
  const { POST: generate } = await import('./weeks/[week]/generate/route')
  const { POST: swap } = await import('./items/[id]/swap/route')
  const { POST: leftovers } = await import('./items/[id]/leftovers/route')
  const week = params({ week: '2026-12-28' })
  expect((await generate(send('POST', { mode: 'fill' }), params({ week: 'soon' }))).status).toBe(400)
  expect((await generate(send('POST', {}), week)).status).toBe(400)
  expect((await generate(send('POST', { mode: 'fill' }), week)).status).toBe(200)
  const gone = params({ id: 'gone' })
  expect((await swap(send('POST', {}), gone)).status).toBe(400)
  expect((await swap(send('POST', { recipeId: 'a' }), gone)).status).toBe(409)
  expect((await leftovers(send('POST', {}), gone)).status).toBe(400)
  expect((await leftovers(send('POST', { fromItemId: 'a' }), gone)).status).toBe(409)
})

it('keeps a fiber count, and daily goals for one person', async () => {
  const { POST } = await import('./quick-adds/route')
  expect(await (await POST(send('POST', { name: 'Oats', fiber: 4 }))).json()).toMatchObject({ fiber: 4 })
  const { PATCH } = await import('../household/[id]/route')
  const { GET } = await import('../household/route')
  const { id } = await db.householdMember.create({ data: { name: 'Goal setter' } })
  const goals = { kcal: 2400, protein: 180, carbs: null, fat: null, fiber: 33 }
  expect((await PATCH(send('PATCH', { goals: { ...goals, kcal: 0 } }), params({ id }))).status).toBe(400)
  expect((await PATCH(send('PATCH', { goals }), params({ id }))).status).toBe(200)
  const members = (await (await GET()).json()) as { id: string; goals: object }[]
  expect(members.find((member) => member.id === id)?.goals).toEqual(goals)
  await db.householdMember.delete({ where: { id } })
})
