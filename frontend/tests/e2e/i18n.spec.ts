import { expect, type Page, test } from '@playwright/test'

/**
 * Clinic language (Settings → Language): Arabic switches the clinic screens to Arabic text and
 * right-to-left layout; the choice is remembered and never leaks into sign-in / the portal.
 * The API is faked in the browser (empty lists, one doctor); the clock is fixed to 2026-12-22.
 */

const NOW = new Date(2026, 11, 22, 10, 0)

async function mockClinicApi(page: Page) {
  // Any list: empty. Registered first, so the specific routes below win.
  await page.route('**/api/v1/**', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { data: [], meta: { page: 1, limit: 100, total: 0 } } })
      : route.fallback(),
  )
  await page.route(/\/api\/v1\/doctors(\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: 'd1',
            name: 'Dr. Lina',
            phone: '+963 11 555 0101',
            isActive: true,
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
          },
        ],
        meta: { page: 1, limit: 100, total: 1 },
      },
    }),
  )
  await page.route(/\/api\/v1\/doctors\/stats\?/, (route) => {
    const zeros = Array<number>(31).fill(0)
    return route.fulfill({
      json: {
        month: '2026-12',
        daysInMonth: 31,
        data: [
          {
            doctorId: 'd1',
            counts: { PENDING: zeros, COMPLETED: zeros, CANCELLED: zeros, MISSED: zeros },
          },
        ],
      },
    })
  })
}

async function openSettings(page: Page) {
  await page.clock.setFixedTime(NOW)
  await mockClinicApi(page)
  await page.goto('/clinic/settings')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

const html = (page: Page) => page.locator('html')

test.describe('clinic language', () => {
  test('English left-to-right by default', async ({ page }) => {
    await openSettings(page)

    await expect(html(page)).toHaveAttribute('dir', 'ltr')
    await expect(html(page)).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
    await expect(page.getByRole('radio', { name: 'English' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  test('Arabic turns the clinic right-to-left and is remembered', async ({ page }) => {
    await openSettings(page)

    await page.getByRole('radio', { name: 'العربية' }).click()

    await expect(html(page)).toHaveAttribute('dir', 'rtl')
    await expect(html(page)).toHaveAttribute('lang', 'ar')
    await expect(page.getByRole('heading', { level: 1, name: 'الإعدادات' })).toBeVisible()
    await expect(page.getByRole('radiogroup', { name: 'لغة العيادة' })).toBeVisible()

    const nav = page.getByRole('navigation', { name: 'العيادة' })
    await expect(nav.getByRole('link', { name: 'الإعدادات' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    // Reading order: the first nav item sits at the right edge.
    const items = nav.getByRole('link')
    const first = await items.first().boundingBox()
    const last = await items.last().boundingBox()
    expect(first && last && first.x > last.x).toBe(true)

    await page.reload()
    await expect(html(page)).toHaveAttribute('dir', 'rtl')
    await expect(page.getByRole('heading', { level: 1, name: 'الإعدادات' })).toBeVisible()
  })

  test('Arabic pages: analytics with Latin digits, and an LTR phone number', async ({ page }) => {
    await openSettings(page)
    await page.getByRole('radio', { name: 'العربية' }).click()
    // The doctors table in Settings keeps the phone number left-to-right.
    await expect(page.locator('bdi[dir="ltr"]', { hasText: '+963 11 555 0101' })).toBeVisible()

    await page
      .getByRole('navigation', { name: 'العيادة' })
      .getByRole('link', { name: 'الإحصائيات' })
      .click()

    await expect(page.getByRole('heading', { level: 1, name: 'الإحصائيات' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'الشهر السابق' })).toBeVisible()
    // Arabic month name, Latin digits.
    await expect(page.getByRole('heading', { level: 2, name: /ديسمبر 2026/ })).toBeVisible()
  })

  test('Arabic appointment form: translated labels and validation', async ({ page }) => {
    await openSettings(page)
    await page.getByRole('radio', { name: 'العربية' }).click()
    await page.goto('/clinic/appointments')

    await page.getByRole('button', { name: 'موعد جديد' }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'موعد جديد' })).toBeVisible()
    await dialog.getByRole('button', { name: 'إنشاء' }).click()
    await expect(dialog.getByText('اختر مريضًا')).toBeVisible()
    await expect(dialog.getByText('اختر طبيبًا').first()).toBeVisible()
    // The close button sits at the inline end — the left edge in RTL.
    const box = await dialog.boundingBox()
    const close = await dialog.getByRole('button', { name: 'إغلاق' }).boundingBox()
    expect(box && close && close.x < box.x + box.width / 2).toBe(true)
  })

  test('sign-in stays English and left-to-right', async ({ page }) => {
    await openSettings(page)
    await page.getByRole('radio', { name: 'العربية' }).click()
    await expect(html(page)).toHaveAttribute('dir', 'rtl')

    await page.getByRole('link', { name: 'تسجيل الدخول' }).click()

    await expect(page).toHaveURL(/\/login$/)
    await expect(html(page)).toHaveAttribute('dir', 'ltr')
    await expect(html(page)).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })

  test('switching back to English restores left-to-right', async ({ page }) => {
    await openSettings(page)
    await page.getByRole('radio', { name: 'العربية' }).click()
    await expect(html(page)).toHaveAttribute('dir', 'rtl')

    await page.getByRole('radio', { name: 'English' }).click()

    await expect(html(page)).toHaveAttribute('dir', 'ltr')
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  })
})
