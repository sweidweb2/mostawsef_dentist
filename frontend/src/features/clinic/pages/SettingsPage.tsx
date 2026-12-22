import { LogIn } from 'lucide-react'
import { Link } from 'react-router-dom'

import { PageContainer, PageHeader } from '@/components/layout'
import { buttonVariants } from '@/components/ui/button'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'

/** Clinic · Settings (public) — empty for now, apart from the way into the admin portal. */
export function SettingsPage() {
  useDocumentTitle('Settings')

  return (
    <PageContainer>
      <PageHeader
        title="Settings"
        actions={
          <Link to="/login" className={buttonVariants({ variant: 'outline' })}>
            <LogIn aria-hidden />
            Sign in
          </Link>
        }
      />
    </PageContainer>
  )
}
