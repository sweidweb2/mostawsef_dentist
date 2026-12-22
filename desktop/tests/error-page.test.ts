import { describe, expect, it } from 'vitest'

import { errorPageHtml, errorPageUrl } from '../src/error-page.js'

const base = {
  appName: 'MyApp',
  title: 'The app could not be displayed',
  message: 'The app screen failed to load.',
  logsDir: 'C:\\Users\\me\\AppData\\Roaming\\MyApp\\logs',
}

describe('errorPageHtml', () => {
  it('shows the app name, title, message and logs folder', () => {
    const html = errorPageHtml(base)
    expect(html).toContain('MyApp')
    expect(html).toContain('The app could not be displayed')
    expect(html).toContain('The app screen failed to load.')
    expect(html).toContain(base.logsDir)
  })

  it('forbids scripts with a CSP', () => {
    expect(errorPageHtml(base)).toContain("default-src 'none'; style-src 'unsafe-inline'")
  })

  it('escapes every interpolated value', () => {
    const html = errorPageHtml({
      ...base,
      title: '<script>alert(1)</script>',
      detail: '"><img src=x onerror=alert(1)>',
      retryUrl: 'http://127.0.0.1:47831/"onclick="x',
    })
    expect(html).not.toContain('<script>alert')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('"onclick="')
    expect(html).toContain('&lt;script&gt;')
  })

  it('renders the retry link and details only when given', () => {
    const without = errorPageHtml(base)
    expect(without).not.toContain('Try again')
    expect(without).not.toContain('Details:')

    const withBoth = errorPageHtml({
      ...base,
      detail: 'ERR_CONNECTION_REFUSED (-102)',
      retryUrl: 'http://127.0.0.1:47831/',
    })
    expect(withBoth).toContain('href="http://127.0.0.1:47831/"')
    expect(withBoth).toContain('Details: ERR_CONNECTION_REFUSED (-102)')
  })
})

describe('errorPageUrl', () => {
  it('is a data: URL that decodes back to the page', () => {
    const url = errorPageUrl(base)
    const prefix = 'data:text/html;charset=utf-8,'
    expect(url.startsWith(prefix)).toBe(true)
    expect(decodeURIComponent(url.slice(prefix.length))).toBe(errorPageHtml(base))
  })
})
