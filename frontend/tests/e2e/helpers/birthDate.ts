import { expect, type Locator, type Page } from '@playwright/test'

/** The open birth-date picker popup (English UI). */
export const birthDatePicker = (page: Page) => page.locator('[data-birth-date-picker]')

/**
 * Picks `YYYY-MM-DD` in a `BirthDatePicker` the way a user does: open it, choose the year
 * (paging through the years), the month, then the day. The popup closes on the day.
 */
export async function pickBirthDate(page: Page, trigger: Locator, key: string) {
  const [year, month, day] = key.split('-').map(Number)
  await trigger.click()
  const picker = birthDatePicker(page)
  await expect(picker).toBeVisible()

  // A filled field opens on its month — go back to the year step.
  const yearStep = picker.getByRole('list', { name: 'Steps' }).getByRole('button').first()
  if (await yearStep.isEnabled()) await yearStep.click()

  const years = picker.getByRole('group', { name: 'Year' })
  for (let i = 0; i < 20; i++) {
    const shown = (await years.getByRole('button').allTextContents()).map(Number)
    if (shown.includes(year)) break
    const direction = year < shown[0] ? 'Earlier years' : 'Later years'
    await picker.getByRole('button', { name: direction }).click()
  }
  await years.getByRole('button', { name: String(year), exact: true }).click()

  const monthName = new Date(2000, month - 1, 1).toLocaleString('en-US', { month: 'long' })
  await picker
    .getByRole('group', { name: 'Month' })
    .getByRole('button', { name: monthName, exact: true })
    .click()

  await picker.getByRole('grid').getByText(String(day), { exact: true }).click()
  await expect(picker).toBeHidden()
}
