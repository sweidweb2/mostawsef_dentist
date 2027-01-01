import { LogIn } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { PageContainer, PageHeader } from '@/components/layout'
import { buttonVariants } from '@/components/ui/button'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'

import { AccountingSection } from '../settings/AccountingSection'
import { BackupSection } from '../settings/BackupSection'
import { DoctorsSection } from '../settings/DoctorsSection'
import { LanguageSection } from '../settings/LanguageSection'
import { type SettingsGroupId, settingsGroupOf } from '../settings/settingsGroups'
import { SettingsNav } from '../settings/SettingsNav'
import { ThemeSection } from '../settings/ThemeSection'
import { WorkCategoriesSection } from '../settings/WorkCategoriesSection'

/** What each group shows; only the chosen group is mounted (and loads its data). */
const GROUP_CONTENT: Record<SettingsGroupId, () => ReactNode> = {
  general: () => (
    <>
      <LanguageSection />
      <ThemeSection />
    </>
  ),
  clinic: () => (
    <>
      <WorkCategoriesSection />
      <DoctorsSection />
    </>
  ),
  accounting: () => <AccountingSection />,
  backups: () => <BackupSection />,
}

/**
 * Clinic · Settings (public) — grouped behind a side nav card (`?section=`): general (language,
 * colour theme), the price list and the doctors, the accounting split, and backups (with the
 * desktop's background mode). Plus the way into the admin portal.
 */
export function SettingsPage() {
  const { t } = useI18n()
  useDocumentTitle(t('settings.title'))
  const [params] = useSearchParams()
  const group = settingsGroupOf(params.get('section'))

  return (
    <PageContainer>
      <PageHeader
        title={t('settings.title')}
        actions={
          <Link to="/login" className={buttonVariants({ variant: 'outline' })}>
            <LogIn aria-hidden className="rtl:-scale-x-100" />
            {t('common.signIn')}
          </Link>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <SettingsNav active={group} />
        <section
          key={group}
          aria-label={t(`settings.groups.${group}.title`)}
          className="flex min-w-0 animate-in flex-col gap-6 duration-200 fade-in-0 motion-reduce:animate-none"
        >
          {GROUP_CONTENT[group]()}
        </section>
      </div>
    </PageContainer>
  )
}
