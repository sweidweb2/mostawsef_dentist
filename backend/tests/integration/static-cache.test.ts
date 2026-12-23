import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'

import { createApp } from '../../src/app.js'
import { loadConfig } from '../../src/config/index.js'

describe('Served frontend caching (desktop)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-'))
  fs.mkdirSync(path.join(dir, 'assets'))
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><div id="root"></div>')
  fs.writeFileSync(path.join(dir, 'assets', 'index-abc123.js'), 'console.log(1)')
  fs.writeFileSync(path.join(dir, 'favicon.svg'), '<svg/>')

  const app = createApp({
    config: loadConfig({
      NODE_ENV: 'test',
      CORS_ORIGINS: 'http://localhost:5173',
      STATIC_DIR: dir,
    }),
  })

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('caches fingerprinted assets forever', async () => {
    const res = await request(app).get('/assets/index-abc123.js')
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable')
  })

  it('makes index.html and other root files revalidate', async () => {
    for (const url of ['/', '/index.html', '/favicon.svg']) {
      const res = await request(app).get(url)
      expect(res.status).toBe(200)
      expect(res.headers['cache-control']).toBe('no-cache')
    }
  })

  it('makes the SPA fallback revalidate', async () => {
    const res = await request(app).get('/clinic/patients').set('Accept', 'text/html')
    expect(res.status).toBe(200)
    expect(res.text).toContain('id="root"')
    expect(res.headers['cache-control']).toBe('no-cache')
  })
})
