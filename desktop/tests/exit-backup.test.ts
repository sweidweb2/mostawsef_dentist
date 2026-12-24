import { describe, expect, it, vi } from 'vitest'

import { requestExitBackup } from '../src/exit-backup.js'

const options = {
  origin: 'http://127.0.0.1:47831',
  internalToken: 'internal',
  accessToken: 'access',
}

function respond(status: number, body: unknown) {
  return vi.fn(
    async () => new Response(JSON.stringify(body), { status }),
  ) as unknown as typeof fetch
}

describe('backup when the app closes', () => {
  it('asks the API for an ON_CLOSE backup with the internal token and the window cookie', async () => {
    const fetchImpl = respond(200, { status: 'CREATED', backup: { fileName: 'backup-1.sql.gz' } })

    await expect(requestExitBackup({ ...options, fetchImpl })).resolves.toBe(
      'CREATED backup-1.sql.gz',
    )
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!
    expect(url).toBe('http://127.0.0.1:47831/api/v1/backups/auto')
    expect(init).toMatchObject({
      method: 'POST',
      headers: { 'x-internal-token': 'internal', Cookie: 'app_access=access' },
      body: JSON.stringify({ trigger: 'ON_CLOSE' }),
    })
  })

  it('reports a skip, an API error and a network failure without throwing', async () => {
    await expect(
      requestExitBackup({
        ...options,
        fetchImpl: respond(200, { status: 'SKIPPED', reason: 'no-changes' }),
      }),
    ).resolves.toBe('SKIPPED no-changes')
    await expect(
      requestExitBackup({ ...options, fetchImpl: respond(500, { code: 'INTERNAL_ERROR' }) }),
    ).resolves.toBe('FAILED 500 INTERNAL_ERROR')
    const offline = vi.fn(async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    await expect(requestExitBackup({ ...options, fetchImpl: offline })).resolves.toBe(
      'FAILED TypeError: fetch failed',
    )
  })
})

describe('backup when the app closes with an update waiting', () => {
  it('asks the API to back up even if nothing changed', async () => {
    const fetchImpl = respond(200, { status: 'CREATED', backup: { fileName: 'b.sql.gz' } })
    await requestExitBackup({ ...options, force: true, fetchImpl })
    const [, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!
    expect((init as RequestInit).body).toBe(JSON.stringify({ trigger: 'ON_CLOSE', force: true }))
  })
})
