/** What goes on the shopping list for a quick add: the parts, or its own name. */
export function buyNames(quickAdd: { name: string; buy: string | null }): string[] {
  const parts = (quickAdd.buy ?? '').split(',').map((part) => part.trim()).filter((part) => part !== '')
  return parts.length > 0 ? parts : [quickAdd.name]
}
