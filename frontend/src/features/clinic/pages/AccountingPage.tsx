import { PageContainer, PageHeader } from '@/components/layout'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'

/** Clinic · Accounting (public) — intentionally empty for now. */
export function AccountingPage() {
  const { t } = useI18n()
  useDocumentTitle(t('accounting.title'))

  return (
    <PageContainer>
      <PageHeader title={t('accounting.title')} />
    </PageContainer>
  )
}
