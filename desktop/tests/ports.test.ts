import net from 'node:net'
import { describe, expect, it } from 'vitest'

import { pickPort } from '../src/ports.js'

function listen(port: number): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen({ port, host: '127.0.0.1' }, () => resolve(server))
  })
}

describe('pickPort', () => {
  it('returns the preferred port when it is free', async () => {
    const free = await pickPort(0)

    expect(await pickPort(free)).toBe(free)
  })

  it('falls back to another free port when the preferred one is taken', async () => {
    const busy = await listen(0)
    const taken = (busy.address() as net.AddressInfo).port

    try {
      const port = await pickPort(taken)

      expect(port).not.toBe(taken)
      expect(port).toBeGreaterThan(0)
    } finally {
      busy.close()
    }
  })
})
