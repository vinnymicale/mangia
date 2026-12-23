import { notFound } from 'next/navigation'
import { getRecipe } from '@/lib/db/recipes'
import { CookingView } from '@/components/CookingView'
import { readScale, scaleQuantity } from '@/lib/scale'
import { toParagraphs, toSteps } from '@/lib/utils'

export const dynamic = 'force-dynamic'

export default async function CookPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ servings?: string | string[] }>
}) {
  const { id } = await params
  const recipe = await getRecipe(id)
  if (recipe === null) notFound()
  const scale = readScale(recipe.servings, (await searchParams).servings)
  const unit = recipe.servings === null ? 'batches' : 'servings'

  return (
    <CookingView
      recipeId={recipe.id}
      title={recipe.title}
      scaled={
        scale.factor === 1
          ? null
          : `Amounts are for ${scale.wanted} ${unit}. The steps are as written, for ${scale.base}.`
      }
      lastCookedAt={recipe.lastCookedAt?.toISOString() ?? null}
      steps={toSteps(recipe.instructions)}
      notes={recipe.notes === null ? [] : toParagraphs(recipe.notes)}
      ingredients={recipe.ingredients.map((row) => ({
        id: row.id,
        quantity: scaleQuantity(row.quantity, scale.factor),
        unit: row.unit,
        name: row.ingredient.name,
        note: row.note,
      }))}
    />
  )
}
