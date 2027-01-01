import type { Locator, Page } from '@playwright/test'

const panel = (page: Page, name: string, state: 'open' | 'empty') =>
  page.getByRole('complementary', { name }).and(page.locator(`[data-state="${state}"]`))

/**
 * The appointments page's side panel while it shows something (a new entry, an appointment, a
 * time block). Closing it leaves the empty panel on desktop, so this one is then hidden.
 */
export const sidePanel = (page: Page, name = 'Calendar details') => panel(page, name, 'open')

/**
 * Shows one section of the appointment panel through its icon bar ("Patient" is shown at first;
 * "Time and doctor", "Notes", "Works in this appointment"); no-op if already shown.
 */
export async function openSection(panel: Locator, name: string) {
  const tab = panel.getByRole('tab', { name, exact: true })
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
}

/** The side panel with nothing chosen: its title and a placeholder outline (desktop only). */
export const emptySidePanel = (page: Page, name = 'Calendar details') => panel(page, name, 'empty')
