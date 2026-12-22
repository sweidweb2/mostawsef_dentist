import { PageContainer, PageHeader } from '@/components/layout'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'

/** Clinic · Analytics (public) — intentionally empty for now. */
export function AnalyticsPage() {
  const { t } = useI18n()
  useDocumentTitle(t('analytics.title'))

  return (
    <PageContainer>
      <PageHeader title={t('analytics.title')} />
    </PageContainer>
  )
}
