import { cn } from 'cn'
import { CalendarDays, ChartColumn, type LucideIcon, Settings, Users, Wallet } from 'lucide-react'
import { NavLink, Outlet } from 'react-router-dom'

import { LocaleBoundary, type MessageKey, useI18n } from '@/i18n'

import { useAppointmentsHomePath } from './appointments/lastCalendar'
import { CLINIC_PATHS } from './paths'

type ClinicNavItem = { to: string; label: MessageKey; icon: LucideIcon }

const NAV_ITEMS: readonly ClinicNavItem[] = [
  { to: CLINIC_PATHS.appointments, label: 'clinic.nav.appointments', icon: CalendarDays },
  { to: CLINIC_PATHS.patients, label: 'clinic.nav.patients', icon: Users },
  { to: CLINIC_PATHS.accounting, label: 'clinic.nav.accounting', icon: Wallet },
  { to: CLINIC_PATHS.analytics, label: 'clinic.nav.analytics', icon: ChartColumn },
  { to: CLINIC_PATHS.settings, label: 'clinic.nav.settings', icon: Settings },
]

/**
 * Clinic shell — public on purpose: the app runs on the clinic's own machine, so the
 * day-to-day clinic pages open without signing in (no route guard here).
 * Layout: the current page + a fixed bottom navigation bar (no top bar; sign-in is in Settings).
 * Everything inside is in the clinic language (English, or Arabic right-to-left — Settings).
 */
export function ClinicLayout() {
  return (
    <LocaleBoundary>
      <ClinicShell />
    </LocaleBoundary>
  )
}

function ClinicShell() {
  const { t } = useI18n()
  // Appointments reopens the last doctor's calendar (or the doctors list).
  const appointmentsHome = useAppointmentsHomePath()
  return (
    <div className="flex min-h-svh flex-col bg-background">
      {/* Bottom padding keeps page content clear of the fixed bottom bar. */}
      <main className="flex-1 pb-20">
        <Outlet />
      </main>

      <nav
        aria-label={t('clinic.nav.label')}
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/80"
      >
        <ul className="mx-auto grid h-16 max-w-xl grid-cols-5">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <li key={label} className="flex">
              <NavLink
                to={to === CLINIC_PATHS.appointments ? appointmentsHome : to}
                className={({ isActive }) =>
                  cn(
                    'flex flex-1 flex-col items-center justify-center gap-1 text-xs font-medium transition-colors outline-none focus-visible:bg-muted',
                    isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                  )
                }
              >
                <Icon className="size-5" aria-hidden />
                {t(label)}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
