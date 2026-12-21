import { Box } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Can } from '@/components/auth'
import { Header } from '@/components/layout/header'
import { Button, buttonVariants } from '@/components/ui/button'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { APP_NAME } from '@/lib/appConfig'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/authStore'

export function HomePage() {
  useDocumentTitle('Home')
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)

  const name = user
    ? user.profile?.displayName ||
      [user.profile?.firstName, user.profile?.lastName].filter(Boolean).join(' ') ||
      user.email
    : null

  return (
    <div className="min-h-svh bg-background">
      <Header>
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-base font-semibold text-foreground">{APP_NAME}</span>
          <div className="flex items-center gap-2">
            {user ? (
              <>
                <Can roles={['SUPER', 'ADMIN']}>
                  <span className="text-xs text-muted-foreground">Admin tools</span>
                </Can>
                <Button type="button" variant="outline" size="sm" onClick={() => void logout()}>
                  Log out
                </Button>
              </>
            ) : (
              <>
                <Link to="/login" className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }))}>
                  Sign in
                </Link>
                <Link to="/register" className={cn(buttonVariants({ size: 'sm' }))}>
                  Register
                </Link>
              </>
            )}
          </div>
        </div>
      </Header>

      <main className="mx-auto flex max-w-lg flex-col items-center gap-4 px-4 py-16 text-center">
        <div className="flex size-16 items-center justify-center rounded-2xl border border-border bg-muted/40">
          <Box className="size-8 text-foreground" aria-hidden />
        </div>
        {user ? (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">Welcome, {name}</h1>
            <p className="text-muted-foreground">
              You are signed in as <span className="font-medium text-foreground">{user.role}</span>
              .
            </p>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">{APP_NAME}</h1>
            <p className="text-muted-foreground">Your app starts here.</p>
          </>
        )}
      </main>
    </div>
  )
}
