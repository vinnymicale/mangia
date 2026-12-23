import { listStaples, suggestStaples } from '@/lib/db/staples'
import { listTagsWithCounts } from '@/lib/db/tags'
import { StaplesEditor } from '@/components/StaplesEditor'
import { TagsEditor } from '@/components/TagsEditor'
import { PageTabs } from '@/components/PageTabs'
import { PageTitle } from '@/components/ui'

export const dynamic = 'force-dynamic'

/**
 * Food-domain curation. Application configuration lives at /settings; the two
 * were one page until settings grew real controls, and the split is by subject
 * rather than by storage: nothing here is about how Mangia is wired up.
 */
export default async function StaplesPage() {
  const [staples, suggested, tags] = await Promise.all([
    listStaples(),
    suggestStaples(),
    listTagsWithCounts(),
  ])

  return (
    <>
      <PageTabs group="Settings" current="/staples" />
      <div className="grid grid-cols-1 items-start gap-14 xl:grid-cols-2 xl:gap-10">
        <section>
          <PageTitle lede="Things you always have. Recipes leave them off the shopping list.">
            Staples
          </PageTitle>
          <StaplesEditor
            initial={staples.map(({ id, name }) => ({ id, name }))}
            suggested={suggested}
          />
        </section>

        {/* Tags accumulate typos and near-duplicates because they are created
            implicitly by saving a recipe. This is the only place to tidy them. */}
        <section>
          <PageTitle lede="Rename a tag to fix a typo, or rename it onto an existing tag to merge the two.">
            Tags
          </PageTitle>
          <TagsEditor initial={tags} />
        </section>
      </div>
    </>
  )
}
