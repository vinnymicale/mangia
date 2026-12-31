/** Whether every word is somewhere in the recipe's name or its ingredients. */
export function matchesRecipe(recipe: { title: string; ingredients: string[] }, query: string): boolean {
  const text = [recipe.title, ...recipe.ingredients].join(' ').toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}
