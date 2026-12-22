import { PageContainer, PageHeader } from '@/components/layout'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'

/** Clinic · Settings (public) — intentionally empty for now. */
export function SettingsPage() {
  useDocumentTitle('Settings')

  return (
    <PageContainer>
      <PageHeader title="Settings" />
    </PageContainer>
  )
}
