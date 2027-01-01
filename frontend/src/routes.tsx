import type { ComponentType } from 'react'
import { redirect, type RouteObject } from 'react-router-dom'

import { RequireRole } from '@/components/auth'
import {
  guestOnlyLoader,
  PORTAL_HOME,
  portalIndexLoader,
  requireAuthLoader,
} from '@/features/auth/guards'
import { LoginPage } from '@/features/auth/LoginPage'
import { CLINIC_HOME, CLINIC_PATHS } from '@/features/clinic/paths'
import { UnexpectedErrorPage } from '@/features/errors/UnexpectedErrorPage'

import { RootLayout } from './RootLayout'

/**
 * Route loader: starts this week's appointments request alongside the page's code — the
 * `:doctorId` calendar's, or every doctor's for the doctors page.
 */
function prefetchCurrentWeek({ params }: { params: { doctorId?: string } }) {
  void import('@/features/clinic/appointments/prefetch').then((m) =>
    m.prefetchCurrentWeek(params.doctorId),
  )
  return null
}

/** UX gate for SUPER-only screens (the API enforces it too): others go to the dashboard. */
function superOnly(Page: ComponentType) {
  return function SuperOnlyPage() {
    return (
      <RequireRole roles={['SUPER']} fallbackTo={PORTAL_HOME}>
        <Page />
      </RequireRole>
    )
  }
}

/**
 * Routes. Sign-in ships in the entry chunk; every other screen is a lazy route, so its code
 * loads on first visit (the TopLoader shows meanwhile). Loaders are the route middleware:
 * they run before a route renders and redirect anonymous / signed-in users.
 */
export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <UnexpectedErrorPage />,
    children: [
      { path: '/login', loader: guestOnlyLoader, element: <LoginPage /> },
      {
        // First launch: the owner chooses the admin password (then the page sends to sign-in).
        path: '/setup',
        loader: guestOnlyLoader,
        lazy: async () => {
          const { SetupPage } = await import('@/features/auth/SetupPage')
          return { Component: SetupPage }
        },
      },
      {
        path: '/recover',
        loader: guestOnlyLoader,
        lazy: async () => {
          const { RecoverPage } = await import('@/features/auth/RecoverPage')
          return { Component: RecoverPage }
        },
      },
      {
        path: '/',
        loader: requireAuthLoader,
        lazy: async () => {
          const { PortalLayout } = await import('@/features/portal/PortalLayout')
          return { Component: PortalLayout }
        },
        children: [
          { index: true, loader: portalIndexLoader },
          {
            path: 'dashboard',
            lazy: async () => {
              const { DashboardPage } = await import('@/features/dashboard/DashboardPage')
              return { Component: DashboardPage }
            },
          },
          {
            path: 'account/password',
            lazy: async () => {
              const { ChangePasswordPage } = await import('@/features/auth/ChangePasswordPage')
              return { Component: ChangePasswordPage }
            },
          },
          {
            path: 'activity-logs',
            lazy: async () => {
              const { ActivityLogsPage } = await import('@/features/activity-logs/ActivityLogsPage')
              return { Component: superOnly(ActivityLogsPage) }
            },
          },
          {
            path: 'error-logs',
            lazy: async () => {
              const { ErrorLogsPage } = await import('@/features/error-logs/ErrorLogsPage')
              return { Component: superOnly(ErrorLogsPage) }
            },
          },
          {
            path: 'backups',
            lazy: async () => {
              const { BackupsPage } = await import('@/features/backups/BackupsPage')
              return { Component: superOnly(BackupsPage) }
            },
          },
          {
            path: 'settings',
            lazy: async () => {
              const { SettingsPage } = await import('@/features/settings/SettingsPage')
              return { Component: superOnly(SettingsPage) }
            },
          },
        ],
      },
      {
        // Public clinic area: no auth loader — it runs on the clinic's own machine.
        path: CLINIC_HOME,
        lazy: async () => {
          const { ClinicLayout } = await import('@/features/clinic/ClinicLayout')
          return { Component: ClinicLayout }
        },
        children: [
          {
            index: true,
            // Appointments as it was left: the last doctor's calendar, or the doctors list.
            loader: async () => {
              const { appointmentsHomePath } =
                await import('@/features/clinic/appointments/lastCalendar')
              return redirect(appointmentsHomePath())
            },
          },
          {
            // The doctors; each opens their own calendar below.
            path: 'appointments',
            // Start this week's request now (the cards count it, the calendar opens on it).
            loader: prefetchCurrentWeek,
            lazy: async () => {
              const { DoctorsPage } = await import('@/features/clinic/pages/DoctorsPage')
              return { Component: DoctorsPage }
            },
          },
          {
            path: 'appointments/:doctorId',
            // Start the first week's request now, alongside the calendar's code (not after mount).
            loader: prefetchCurrentWeek,
            lazy: async () => {
              const { AppointmentsPage } = await import('@/features/clinic/pages/AppointmentsPage')
              return { Component: AppointmentsPage }
            },
          },
          {
            path: 'patients',
            lazy: async () => {
              const { PatientsPage } = await import('@/features/clinic/pages/PatientsPage')
              return { Component: PatientsPage }
            },
          },
          {
            path: 'patients/:patientId',
            lazy: async () => {
              const { PatientDetailsPage } =
                await import('@/features/clinic/pages/PatientDetailsPage')
              return { Component: PatientDetailsPage }
            },
          },
          {
            path: 'accounting',
            lazy: async () => {
              const { AccountingPage } = await import('@/features/clinic/pages/AccountingPage')
              return { Component: AccountingPage }
            },
          },
          {
            path: 'accounting/:period',
            lazy: async () => {
              const { AccountingPeriodPage } =
                await import('@/features/clinic/pages/AccountingPeriodPage')
              return { Component: AccountingPeriodPage }
            },
          },
          // The works page is gone (works live on the patient page): old links land on patients.
          { path: 'works', loader: () => redirect(CLINIC_PATHS.patients) },
          {
            path: 'analytics',
            lazy: async () => {
              const { AnalyticsPage } = await import('@/features/clinic/pages/AnalyticsPage')
              return { Component: AnalyticsPage }
            },
          },
          {
            path: 'settings',
            lazy: async () => {
              const { SettingsPage } = await import('@/features/clinic/pages/SettingsPage')
              return { Component: SettingsPage }
            },
          },
        ],
      },
      {
        path: '*',
        lazy: async () => {
          const { NotFoundPage } = await import('@/features/errors/NotFoundPage')
          return { Component: NotFoundPage }
        },
      },
    ],
  },
]
