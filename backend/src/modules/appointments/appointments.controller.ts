import type { NextFunction, Request, Response } from 'express'

import type {
  CreateAppointmentBody,
  ListAppointmentsQuery,
  PatientOptionsQuery,
  UpdateAppointmentBody,
} from './appointments.schema.js'
import type { AppointmentsService } from './appointments.service.js'

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>

export type AppointmentsController = {
  list: Handler
  create: Handler
  update: Handler
  remove: Handler
  patientOptions: Handler
  doctorOptions: Handler
}

export function createAppointmentsController(service: AppointmentsService): AppointmentsController {
  return {
    async list(req, res, next) {
      try {
        const data = await service.list(req.query as unknown as ListAppointmentsQuery)
        res.status(200).json({ data })
      } catch (error) {
        next(error)
      }
    },
    async create(req, res, next) {
      try {
        res.status(201).json(await service.create(req.body as CreateAppointmentBody))
      } catch (error) {
        next(error)
      }
    },
    async update(req, res, next) {
      try {
        const body = req.body as UpdateAppointmentBody
        res.status(200).json(await service.update(String(req.params.id), body))
      } catch (error) {
        next(error)
      }
    },
    async patientOptions(req, res, next) {
      try {
        const { search } = req.query as unknown as PatientOptionsQuery
        res.status(200).json({ data: await service.patientOptions(search) })
      } catch (error) {
        next(error)
      }
    },
    async doctorOptions(_req, res, next) {
      try {
        res.status(200).json({ data: await service.doctorOptions() })
      } catch (error) {
        next(error)
      }
    },
    async remove(req, res, next) {
      try {
        await service.remove(String(req.params.id))
        res.status(204).end()
      } catch (error) {
        next(error)
      }
    },
  }
}
