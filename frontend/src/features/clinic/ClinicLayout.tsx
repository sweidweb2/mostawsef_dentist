import { cn } from 'cn'
import { CalendarDays, ChartColumn, LogIn, type LucideIcon, Settings } from 'lucide-react'
import { Link, NavLink, Outlet } from 'react-router-dom'

import { buttonVariants } from '@/components/ui/button'
import { APP_NAME } from '@/lib/appConfig'

import { CLINIC_PATHS } from './paths'

type ClinicNavItem = { to: string; label: string; icon: LucideIcon }

const NAV_ITEMS: readonly ClinicNavItem[] = [
  { to: CLINIC_PATHS.appointments, label: 'Appointments', icon: CalendarDays },
  { to: CLINIC_PATHS.analytics, label: 'Analytics', icon: ChartColumn },
  { to: CLINIC_PATHS.settings, label: 'Settings', icon: Settings },
]

/**
 * Clinic shell — public on purpose: the app runs on the clinic's own machine, so the
 * day-to-day clinic pages open without signing in (no route guard here).
 * Layout: slim top bar + the current page + a fixed bottom navigation bar.
 */
export function ClinicLayout() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between border-b bg-background px-4">
        <span className="font-semibold tracking-tight">
          {APP_NAME} <span className="font-normal text-muted-foreground">· Clinic</span>
        </span>
        <Link to="/login" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
          <LogIn aria-hidden />
          Sign in
        </Link>
      </header>

      {/* Bottom padding keeps page content clear of the fixed bottom bar. */}
      <main className="flex-1 pb-20">
        <Outlet />
      </main>

      <nav
        aria-label="Clinic"
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/80"
      >
        <ul className="mx-auto grid h-16 max-w-md grid-cols-3">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <li key={to} className="flex">
              <NavLink
                to={to}
                className={({ isActive }) =>
                  cn(
                    'flex flex-1 flex-col items-center justify-center gap-1 text-xs font-medium transition-colors outline-none focus-visible:bg-muted',
                    isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                  )
                }
              >
                <Icon className="size-5" aria-hidden />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
