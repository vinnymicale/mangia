import { describeConfig } from '@/lib/config'
import { lastBackupRun } from '@/lib/backup/scheduler'
import { listMembers } from '@/lib/db/household'
import { AiSettingsPanel } from '@/components/settings/AiSettingsPanel'
import { HouseholdSettingsPanel } from '@/components/settings/HouseholdSettingsPanel'
import { DietSettingsPanel } from '@/components/settings/DietSettingsPanel'
import { BackupSettingsPanel } from '@/components/settings/BackupSettingsPanel'
import { NutritionSettingsPanel } from '@/components/settings/NutritionSettingsPanel'
import { PageTabs } from '@/components/PageTabs'
import { PageTitle } from '@/components/ui'

export const dynamic = 'force-dynamic'

/**
 * Application configuration only. Anything about food -- staples, tags,
 * ingredient nutrition -- is on the tabs beside this one.
 *
 * Every value here takes effect without a restart. Configuration is read fresh
 * on each use rather than cached at startup, and saving anything about backups
 * re-registers the timer, so nothing on this page is waiting on a bounce.
 */
export default async function SettingsPage() {
  const [config, members] = await Promise.all([describeConfig(), listMembers()])

  return (
    <>
      <PageTabs group="Settings" current="/settings" />
      <PageTitle lede="How Mangia is wired up. Values saved here take effect immediately.">
        Settings
      </PageTitle>

      <div className="card-columns mt-8">
        <HouseholdSettingsPanel initial={members} />
        <DietSettingsPanel initial={{ plan: config.plan, diet: config.diet }} />
        <AiSettingsPanel initial={config.llm} />
        <NutritionSettingsPanel initial={config.usda} />
        <BackupSettingsPanel initial={config.drive} initialRun={lastBackupRun()} />
      </div>
    </>
  )
}
