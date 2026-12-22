import { PageContainer, PageHeader } from '@/components/layout'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'

/** Clinic · Appointments (public) — intentionally empty for now. */
export function AppointmentsPage() {
  useDocumentTitle('Appointments')

  return (
    <PageContainer>
      <PageHeader title="Appointments" />
    </PageContainer>
  )
}
