import { PageContainer, PageHeader } from '@/components/layout'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'

/** Clinic · Manage works (public) — intentionally empty for now. */
export function WorksPage() {
  const { t } = useI18n()
  useDocumentTitle(t('works.title'))

  return (
    <PageContainer>
      <PageHeader title={t('works.title')} />
    </PageContainer>
  )
}
