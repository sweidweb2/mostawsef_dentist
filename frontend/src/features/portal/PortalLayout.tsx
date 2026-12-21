import { cn } from 'cn'
import { LayoutDashboard } from 'lucide-react'
import { Navigate, NavLink, Outlet } from 'react-router-dom'

import { Header } from '@/components/layout'
import { APP_NAME } from '@/lib/appConfig'
import { useAuthStore } from '@/stores/authStore'

import { UserMenu } from './components/UserMenu'

const NAV_ITEMS = [{ to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard }] as const

/**
 * Signed-in shell: top navbar (brand · nav · avatar menu) + the current page.
 * Route middleware (`requireAuthLoader`) guards entry; this also reacts while mounted —
 * sign-out or an expired session (refresh failed) sends the user back to sign-in.
 */
export function PortalLayout() {
  const isSignedIn = useAuthStore((s) => Boolean(s.user))

  if (!isSignedIn) {
    return <Navigate to="/login" replace />
  }

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <Header
        leading={<span className="font-semibold tracking-tight">{APP_NAME}</span>}
        trailing={<UserMenu />}
      >
        <nav aria-label="Main" className="ml-6 flex items-center gap-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                )
              }
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </NavLink>
          ))}
        </nav>
      </Header>

      <main className="flex-1">
        <Outlet />
      </main>
    </div>
  )
}
