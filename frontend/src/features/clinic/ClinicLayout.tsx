import { cn } from 'cn'
import { CalendarDays, ChartColumn, type LucideIcon, Settings, Stethoscope } from 'lucide-react'
import { NavLink, Outlet } from 'react-router-dom'

import { CLINIC_PATHS } from './paths'

type ClinicNavItem = { to: string; label: string; icon: LucideIcon }

const NAV_ITEMS: readonly ClinicNavItem[] = [
  { to: CLINIC_PATHS.appointments, label: 'Appointments', icon: CalendarDays },
  { to: CLINIC_PATHS.doctors, label: 'Doctors', icon: Stethoscope },
  { to: CLINIC_PATHS.analytics, label: 'Analytics', icon: ChartColumn },
  { to: CLINIC_PATHS.settings, label: 'Settings', icon: Settings },
]

/**
 * Clinic shell — public on purpose: the app runs on the clinic's own machine, so the
 * day-to-day clinic pages open without signing in (no route guard here).
 * Layout: the current page + a fixed bottom navigation bar (no top bar; sign-in is in Settings).
 */
export function ClinicLayout() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      {/* Bottom padding keeps page content clear of the fixed bottom bar. */}
      <main className="flex-1 pb-20">
        <Outlet />
      </main>

      <nav
        aria-label="Clinic"
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/80"
      >
        <ul className="mx-auto grid h-16 max-w-md grid-cols-4">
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
