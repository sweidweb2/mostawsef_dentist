import { redirect, type RouteObject } from 'react-router-dom'

import { guestOnlyLoader, portalIndexLoader, requireAuthLoader } from '@/features/auth/guards'
import { LoginPage } from '@/features/auth/LoginPage'
import { CLINIC_HOME, CLINIC_PATHS } from '@/features/clinic/paths'
import { UnexpectedErrorPage } from '@/features/errors/UnexpectedErrorPage'

import { RootLayout } from './RootLayout'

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
          { index: true, loader: () => redirect(CLINIC_PATHS.appointments) },
          {
            path: 'appointments',
            lazy: async () => {
              const { AppointmentsPage } = await import('@/features/clinic/pages/AppointmentsPage')
              return { Component: AppointmentsPage }
            },
          },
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
