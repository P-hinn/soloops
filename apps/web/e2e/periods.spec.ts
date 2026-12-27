import { expect, test } from './fixtures'

test.use({ timezoneId: 'Europe/Berlin' })

test('Vormonat zeigt den ganzen Februar und sendet lokale Kalendertage', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2024-03-01T00:15:00+01:00'))
  await page.goto('/time')
  const request = page.waitForRequest('**/api/time/report?from=2024-02-01&to=2024-02-29')
  await page.getByRole('button', { name: 'Vormonat' }).click()
  await request
  await expect(page.locator('#time-from')).toHaveValue('2024-02-01')
  await expect(page.locator('#time-to')).toHaveValue('2024-02-29')
  await page.locator('#time-to').fill('2024-01-31')
  await expect(page.getByText('Das Enddatum liegt vor dem Startdatum.')).toBeVisible()
  await page.getByRole('button', { name: 'Heute', exact: true }).click()
  await expect(page.locator('#time-from')).toHaveValue('2024-03-01')
  await expect(page.locator('#time-to')).toHaveValue('2024-03-01')
})

test('Rechnungsentwurf schlägt den vollständigen Vormonat vor', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2024-03-01T00:15:00+01:00'))
  await page.goto('/invoices')
  await page.getByRole('button', { name: 'Aus Zeiten erstellen' }).click()
  const dates = page.locator('form input[type=date]')
  await expect(dates.first()).toHaveValue('2024-02-01')
  await expect(dates.last()).toHaveValue('2024-02-29')
})
