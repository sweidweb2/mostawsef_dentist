import { PageContainer, PageHeader } from '@/components/layout'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'

/** Clinic · Analytics (public) — intentionally empty for now. */
export function AnalyticsPage() {
  useDocumentTitle('Analytics')

  return (
    <PageContainer>
      <PageHeader title="Analytics" />
    </PageContainer>
  )
}
