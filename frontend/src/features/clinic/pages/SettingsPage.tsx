import { LogIn } from 'lucide-react'
import { Link } from 'react-router-dom'

import { PageContainer, PageHeader } from '@/components/layout'
import { buttonVariants } from '@/components/ui/button'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'

import { AccountingSection } from '../settings/AccountingSection'
import { BackupSection } from '../settings/BackupSection'
import { DoctorsSection } from '../settings/DoctorsSection'
import { LanguageSection } from '../settings/LanguageSection'
import { ThemeSection } from '../settings/ThemeSection'
import { WorkCategoriesSection } from '../settings/WorkCategoriesSection'

/**
 * Clinic · Settings (public) — the clinic language, the colour theme, the price list, the doctors, where backups go
 * (and the desktop's background mode), and the way into the admin portal.
 */
export function SettingsPage() {
  const { t } = useI18n()
  useDocumentTitle(t('settings.title'))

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
      <div className="flex flex-col gap-6">
        <LanguageSection />
        <ThemeSection />
        <WorkCategoriesSection />
        <DoctorsSection />
        <AccountingSection />
        <BackupSection />
      </div>
    </PageContainer>
  )
}
