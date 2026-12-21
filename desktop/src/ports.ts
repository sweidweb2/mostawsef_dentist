import net from 'node:net'

function tryListen(port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.once('error', reject)
    server.listen({ port, host: '127.0.0.1' }, () => {
      const address = server.address()
      const bound = typeof address === 'object' && address ? address.port : port
      server.close(() => resolve(bound))
    })
  })
}

/**
 * Prefer a fixed port (keeps the page origin — and so login/localStorage — stable across
 * launches); fall back to any free port if something else is using it.
 */
export async function pickPort(preferred: number): Promise<number> {
  try {
    return await tryListen(preferred)
  } catch {
    return tryListen(0)
  }
}
