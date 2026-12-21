import { PageContainer, PageHeader } from '@/components/layout'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'

/** Portal home — intentionally empty for now. */
export function DashboardPage() {
  useDocumentTitle('Dashboard')

  return (
    <PageContainer>
      <PageHeader title="Dashboard" />
    </PageContainer>
  )
}
