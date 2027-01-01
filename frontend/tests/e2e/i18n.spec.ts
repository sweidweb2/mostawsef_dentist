import { expect, type Page, test } from '@playwright/test'

import { sidePanel } from './helpers/sidePanel'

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
  await page.route('**/api/v1/backup-settings', (route) =>
    route.fulfill({
      json: {
        folder: 'E:\\Backups',
        fallbackFolder: null,
        autoEnabled: true,
        keepAutomatic: 30,
        autoFormat: 'DUMP',
        defaultFolder: 'C:\\Users\\clinic\\AppData\\Roaming\\mostawsef-dentist\\backups',
        folderState: 'OK',
        fallbackFolderState: 'NOT_SET',
        canEdit: true,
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
    await page
      .getByRole('navigation', { name: 'أقسام الإعدادات' })
      .getByRole('link', { name: /^قائمة الأسعار والأطباء/ })
      .click()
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
    await page.goto('/clinic/appointments/d1')

    await page.getByRole('button', { name: 'موعد جديد' }).click()

    const dialog = sidePanel(page, 'تفاصيل التقويم')
    await expect(dialog.getByRole('heading', { name: 'موعد جديد' })).toBeVisible()
    await expect(dialog.getByRole('tab', { name: 'الوقت والطبيب' })).toBeVisible()
    await dialog.getByRole('button', { name: 'إنشاء' }).click()
    await expect(dialog.getByText('اختر مريضًا')).toBeVisible()
    // The panel's header reads right to left: its close button is at the left edge.
    const box = await dialog.boundingBox()
    const close = await dialog.getByRole('button', { name: 'إغلاق' }).boundingBox()
    expect(box && close && close.x < box.x + box.width / 2).toBe(true)
  })

  test('Arabic: active switches, the schedule button and the accounting doctor tabs', async ({
    page,
  }) => {
    await openSettings(page)
    await page.route(/\/api\/v1\/patients(\?.*)?$/, (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: 'p1',
              fullName: 'Maya Nassar',
              fileNumber: 'F-001',
              phone: null,
              motherName: null,
              dateOfBirth: null,
              bloodType: null,
              isActive: true,
              createdAt: NOW.toISOString(),
              updatedAt: NOW.toISOString(),
              visitsCount: 0,
              lastVisit: null,
              balance: { due: 0, refund: 0 },
            },
          ],
          meta: { page: 1, limit: 20, total: 1 },
        },
      }),
    )
    await page.route(/\/api\/v1\/accounting\/period\?/, (route) =>
      route.fulfill({
        json: {
          from: '2026-12-01',
          to: '2027-01-01',
          totals: { received: 0, refunded: 0, net: 0, count: 0, works: 0 },
          rows: { data: [], meta: { page: 1, limit: 20, total: 0 } },
          doctors: [{ id: 'd1', name: 'Dr. Lina' }],
        },
      }),
    )
    // The month's doctor settlements: none.
    await page.route(/\/api\/v1\/accounting\/settlements\?/, (route) =>
      route.fulfill({
        json: {
          from: '2026-12-01',
          to: '2027-01-01',
          totals: { count: 0, total: 0, lab: 0, doctorAmount: 0, centerAmount: 0 },
          rows: { data: [], meta: { page: 1, limit: 20, total: 0 } },
        },
      }),
    )
    await page.getByRole('radio', { name: 'العربية' }).click()
    await expect(html(page)).toHaveAttribute('dir', 'rtl')

    // Settings: the Active switch and its hint.
    await page
      .getByRole('navigation', { name: 'أقسام الإعدادات' })
      .getByRole('link', { name: /^قائمة الأسعار والأطباء/ })
      .click()
    await expect(page.getByRole('switch', { name: 'Dr. Lina نشط' })).toBeChecked()
    await expect(page.getByText('غير النشط يحتفظ بسجله').first()).toBeVisible()

    // Patients: the schedule button asks for the doctor, whose calendar opens a new appointment
    // for that patient.
    await page.route('**/api/v1/appointments/lookups/doctors', (route) =>
      route.fulfill({ json: { data: [{ id: 'd1', name: 'Dr. Lina' }] } }),
    )
    await page.goto('/clinic/patients')
    await page.getByRole('button', { name: 'موعد جديد لـ Maya Nassar' }).click()
    await expect(page).toHaveURL(/\/clinic\/appointments$/)
    await expect(page.getByText('موعد جديد لـ Maya Nassar: اختر الطبيب.')).toBeVisible()
    await page
      .getByRole('list', { name: 'الأطباء' })
      .getByRole('button', { name: /Dr\. Lina/ })
      .click()
    await expect(page).toHaveURL(/\/clinic\/appointments\/d1$/)
    const dialog = sidePanel(page, 'تفاصيل التقويم')
    await expect(dialog.getByRole('heading', { name: 'موعد جديد' })).toBeVisible()
    await expect(dialog).toContainText('Maya Nassar')

    // Accounting month: the doctor tabs.
    await page.goto('/clinic/accounting/2026-12')
    const tabs = page.getByRole('tablist', { name: 'الطبيب' })
    await expect(tabs.getByRole('tab')).toHaveText(['كل الأطباء', 'Dr. Lina'])
    await expect(tabs.getByRole('tab', { name: 'كل الأطباء' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    // Reading order: "All doctors" comes first, at the right.
    const all = await tabs.getByRole('tab', { name: 'كل الأطباء' }).boundingBox()
    const lina = await tabs.getByRole('tab', { name: 'Dr. Lina' }).boundingBox()
    expect(all && lina && all.x > lina.x).toBe(true)
  })

  test('Arabic backups settings: translated, with left-to-right folder paths', async ({ page }) => {
    await openSettings(page)
    await page.getByRole('radio', { name: 'العربية' }).click()
    const groups = page.getByRole('navigation', { name: 'أقسام الإعدادات' })
    await groups.getByRole('link', { name: /^النسخ الاحتياطية/ }).click()
    await expect(groups.getByRole('link', { name: /^النسخ الاحتياطية/ })).toHaveAttribute(
      'aria-current',
      'page',
    )
    // Right to left: the side card sits to the right of the content.
    const navBox = await groups.boundingBox()
    const contentBox = await page.getByRole('region', { name: 'النسخ الاحتياطية' }).boundingBox()
    expect(navBox!.x).toBeGreaterThanOrEqual(contentBox!.x + contentBox!.width)

    const section = page.getByRole('form', { name: 'النسخ الاحتياطية' })
    await expect(section).toBeVisible()
    const folder = section.getByRole('textbox', { name: 'مجلد النسخ الاحتياطية', exact: true })
    await expect(folder).toHaveValue('E:\\Backups')
    await expect(folder).toHaveAttribute('dir', 'ltr')
    await expect(section.getByText('متاح', { exact: true })).toBeVisible()
    await expect(section.getByRole('switch', { name: 'نسخ احتياطي تلقائي' })).toBeChecked()
    await expect(section.getByRole('button', { name: 'حفظ إعدادات النسخ' })).toBeVisible()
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
