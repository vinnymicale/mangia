import { redirect } from 'next/navigation'

/** Now part of "What can I make?". Kept so an old bookmark still works. */
export default async function LeftoversPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>
}) {
  const { q } = await searchParams
  redirect(q ? `/pantry?q=${encodeURIComponent(q)}` : '/pantry')
}
