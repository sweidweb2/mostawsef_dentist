import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { createApp } from '../../src/app.js'
import { loadConfig } from '../../src/config/index.js'
import { errorHandler } from '../../src/errors/error.middleware.js'
import { validate } from '../../src/middleware/validate.js'
import { paginationQuerySchema } from '../../src/modules/_shared/pagination.schema.js'

/** Minimal app exercising `validate` for query + params (no auth / DB). */
function createListApp() {
  const app = express()
  const idParamsSchema = z.object({ id: z.string().trim().min(1) })

  app.get('/items', validate({ query: paginationQuerySchema }), (req, res) => {
    const { page, limit } = req.query as unknown as z.infer<typeof paginationQuerySchema>
    res.status(200).json({ data: [], meta: { page, limit } })
  })
  app.get('/items/:id', validate({ params: idParamsSchema }), (req, res) => {
    res.status(200).json({ id: req.params.id })
  })
  app.use(errorHandler)
  return app
}

describe('Zod request validation', () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: '3000',
    CORS_ORIGINS: 'http://localhost:5173',
    TRUST_PROXY: 'false',
  })
  const app = createApp({ config })
  const listApp = createListApp()

  it('rejects invalid body with 400 VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email', password: 'x' })

    expect(res.status).toBe(400)
    expect(res.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Validation failed',
    })
    expect(res.body.details).toBeTruthy()
  })

  it('rejects invalid query with 400 VALIDATION_ERROR', async () => {
    const res = await request(listApp).get('/items').query({ limit: '0' })

    expect(res.status).toBe(400)
    expect(res.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Validation failed',
    })
  })

  it('rejects invalid params with 400 VALIDATION_ERROR', async () => {
    const res = await request(listApp).get('/items/%20')

    expect(res.status).toBe(400)
    expect(res.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Validation failed',
    })
  })

  it('accepts valid query and returns coerced values', async () => {
    const res = await request(listApp).get('/items').query({ page: '2', limit: '10' })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      data: [],
      meta: { page: 2, limit: 10 },
    })
  })
})
