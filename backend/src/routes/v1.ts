import { Router } from 'express'
import type { Pool } from 'pg'

import type { AppConfig } from '../config/index.js'
import { loadConfig } from '../config/index.js'
import { createAccountingModule } from '../modules/accounting/index.js'
import { createActivityLogsModule } from '../modules/activity-logs/index.js'
import {
  completePastAppointments,
  createAppointmentsModule,
} from '../modules/appointments/index.js'
import { createAuthModule } from '../modules/auth/index.js'
import { createBackupsModule } from '../modules/backups/index.js'
import { createCalendarBlocksModule } from '../modules/calendar-blocks/index.js'
import { createDoctorsModule } from '../modules/doctors/index.js'
import { createErrorLogsModule } from '../modules/error-logs/index.js'
import { createHealthRoutes } from '../modules/health/health.routes.js'
import { createPatientsModule } from '../modules/patients/index.js'
import { createUsersModule } from '../modules/users/index.js'
import { createVisitsModule } from '../modules/visits/index.js'
import { createWorkCategoriesModule } from '../modules/work-categories/index.js'
import { createWorksModule } from '../modules/works/index.js'

export type V1Deps = {
  pool?: Pool
  config?: AppConfig
}

export function createV1Router(deps: V1Deps = {}): Router {
  const router = Router()
  const config = deps.config ?? loadConfig()

  router.use('/health', createHealthRoutes(deps.pool))
  const backups = createBackupsModule(config)
  // While a restore replaces the clinic data, other writes are refused (they'd be lost).
  router.use(backups.restoreWriteGuard)
  router.use('/auth', createAuthModule(config))
  router.use('/activity-logs', createActivityLogsModule(config))
  router.use('/error-logs', createErrorLogsModule(config))
  router.use('/users', createUsersModule(config))
  router.use('/backups', backups.backups)
  router.use('/backup-settings', backups.settings)
  router.use('/appointments/:id/visits', createVisitsModule())
  router.use('/appointments', createAppointmentsModule())
  router.use('/calendar-blocks', createCalendarBlocksModule())
  router.use('/doctors', createDoctorsModule(completePastAppointments))
  router.use('/patients', createPatientsModule(completePastAppointments))
  router.use('/work-categories', createWorkCategoriesModule())
  router.use('/works', createWorksModule())
  router.use('/accounting', createAccountingModule())

  return router
}
