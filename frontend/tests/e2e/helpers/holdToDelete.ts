import { expect, type Locator } from '@playwright/test'

/** Must match `HOLD_MS` in `HoldToDeleteDialog`. */
const HOLD_MS = 1200

/** Presses the pointer on the button for `ms`, then lets go. */
async function holdFor(button: Locator, ms: number) {
  const page = button.page()
  await button.hover()
  await page.mouse.down()
  await page.waitForTimeout(ms)
  await page.mouse.up()
}

/**
 * Confirms a delete-for-good dialog (`HoldToDeleteDialog`): the button stays locked until the
 * delete word is typed, a short press does nothing, and a full hold deletes.
 */
export async function confirmHoldToDelete(dialog: Locator, buttonName: string) {
  const button = dialog.getByRole('button', { name: buttonName })
  await expect(button).toBeDisabled()
  await dialog.getByLabel('Type “delete” to confirm').fill('delete')
  await expect(button).toBeEnabled()
  await holdFor(button, 200)
  await expect(dialog).toBeVisible()
  await holdFor(button, HOLD_MS + 300)
}
