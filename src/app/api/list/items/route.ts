import { NextResponse } from 'next/server'
import { z } from 'zod'
import {
  addManualItem,
  aisleOf,
  clearCheckedItems,
  clearList,
  getShoppingList,
  listPlacements,
  toggleItemChecked,
} from '@/lib/db/shoppingList'

const PostSchema = z.object({
  name: z.string().trim().min(1),
  quantity: z.number().nullable().default(null),
  unit: z.string().nullable().default(null),
})

const PatchSchema = z.object({ itemId: z.string().min(1), checked: z.boolean() })

export async function GET() {
  return NextResponse.json({ items: await getShoppingList() })
}

export async function POST(request: Request) {
  const parsed = PostSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Expected a "name" field.' }, { status: 400 })
  }
  const item = await addManualItem(parsed.data)
  return NextResponse.json(
    {
      id: item.id,
      // addManualItem links an ingredient only when the name is already
      // known, so a non-food entry like "batteries" comes back unlinked and
      // the typed name is what the row is called.
      name: item.ingredient?.name ?? parsed.data.name,
      quantity: item.quantity,
      unit: item.unit,
      checked: item.checked,
      category: aisleOf(item, await listPlacements()),
      aisleOrder: item.aisleOrder,
      snack: false,
      sourceTitles: [],
      sale: null,
    },
    { status: 201 },
  )
}

export async function PATCH(request: Request) {
  const parsed = PatchSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Expected "itemId" and "checked".' }, { status: 400 })
  }
  if (!(await toggleItemChecked(parsed.data.itemId, parsed.data.checked))) {
    return NextResponse.json({ error: 'That item is no longer on the list.' }, { status: 404 })
  }
  return NextResponse.json({ ok: true })
}

/** Clears what is checked, or with `?all=1` everything. */
export async function DELETE(request: Request) {
  const all = new URL(request.url).searchParams.get('all') === '1'
  return NextResponse.json({ removed: await (all ? clearList() : clearCheckedItems()) })
}
