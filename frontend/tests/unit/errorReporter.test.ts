import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/services/api'
import { reportClientError, resetErrorReporterForTests } from '@/services/errorReporter'

describe('reportClientError', () => {
  const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))

  beforeEach(() => {
    resetErrorReporterForTests()
    fetchMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function sentBodies() {
    return fetchMock.mock.calls.map((call) => {
      const [url, init] = call as unknown as [string, RequestInit]
      return { url, body: JSON.parse(String(init.body)) as Record<string, unknown> }
    })
  }

  it('posts a render crash with the route path', () => {
    window.history.pushState({}, '', '/activity-logs?q=jane')
    reportClientError(new TypeError('x is undefined'), 'render', { componentStack: 'at Page' })

    const [sent] = sentBodies()
    expect(sent!.url).toMatch(/\/error-logs\/client$/)
    expect(sent!.body).toMatchObject({
      kind: 'render',
      name: 'TypeError',
      message: 'x is undefined',
      componentStack: 'at Page',
      route: '/activity-logs',
    })
  })

  it('reports the same error only once', () => {
    const error = new Error('boom')
    reportClientError(error, 'render')
    reportClientError(error, 'render')
    reportClientError(new Error('boom'), 'render') // same message within a minute
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('ignores API failures and aborted requests', () => {
    reportClientError(new ApiError(500, 'Internal server error'), 'rejection')
    reportClientError(new DOMException('aborted', 'AbortError'), 'rejection')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('caps reports per session', () => {
    for (let i = 0; i < 30; i++) reportClientError(new Error(`e${i}`), 'error')
    expect(fetchMock).toHaveBeenCalledTimes(20)
  })

  it('never throws when the report itself fails', () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    expect(() => reportClientError('plain string', 'rejection')).not.toThrow()
    expect(sentBodies()[0]!.body).toMatchObject({ message: 'plain string' })
  })
})
