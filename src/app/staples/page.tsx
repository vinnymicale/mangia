import { listStaplesByKind, suggestStaples } from '@/lib/db/staples'
import { listTagsWithCounts } from '@/lib/db/tags'
import { listQuickAdds } from '@/lib/db/quickAdds'
import { SNACK_IDEAS } from '@/lib/plan/snacks'
import { QuickAddStaples } from '@/components/QuickAddStaples'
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
  const [staples, suggested, tags, quickAdds] = await Promise.all([
    listStaplesByKind(),
    suggestStaples(),
    listTagsWithCounts(),
    listQuickAdds(),
  ])
  const names = new Set(quickAdds.map((quickAdd) => quickAdd.name.toLowerCase()))
  const ideas = SNACK_IDEAS.filter((idea) => !names.has(idea.name.toLowerCase())).length

  return (
    <>
      <PageTabs group="Settings" current="/staples" />
      <div className="grid grid-cols-1 items-start gap-14 xl:grid-cols-2 xl:gap-10">
        <section>
          <PageTitle lede="Things you always have, so they stay off the shopping list.">
            Staples
          </PageTitle>
          <StaplesEditor
            initial={staples}
            suggested={suggested}
          />
          <div className="mt-10">
            <QuickAddStaples quickAdds={quickAdds} ideas={ideas} />
          </div>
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
