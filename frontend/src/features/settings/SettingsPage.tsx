import { PageContainer, PageHeader } from '@/components/layout'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'

import { AppUpdatesCard } from './components/AppUpdatesCard'

/** SUPER portal · Settings — settings of the installed app itself (not the clinic's). */
export function SettingsPage() {
  useDocumentTitle('Settings')

  return (
    <PageContainer>
      <PageHeader title="Settings" description="Settings of the app installed on this computer." />
      <AppUpdatesCard />
    </PageContainer>
  )
}
