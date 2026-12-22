import { LogIn } from 'lucide-react'
import { Link } from 'react-router-dom'

import { PageContainer, PageHeader } from '@/components/layout'
import { buttonVariants } from '@/components/ui/button'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'

import { WorkCategoriesSection } from '../settings/WorkCategoriesSection'

/** Clinic · Settings (public) — the price list, and the way into the admin portal. */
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
      <WorkCategoriesSection />
    </PageContainer>
  )
}
