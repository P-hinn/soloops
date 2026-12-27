import { test, expect } from './fixtures'

test.describe('Update', () => {
  test.use({ signedIn: false })
  test('Neue Tour zeigt fünf Ziele, kehrt zurück und erscheint nur einmal', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('soloops.token', 'e2e-token'))
    await page.goto('/projects')
    const popup = page.getByRole('dialog', { name: 'Was ist neu?' })
    await popup.getByRole('button', { name: /Neue Tour starten/ }).click()
    for (const [index, path] of ['/', '/', '/time', '/invoices', '/settings'].entries()) {
      await expect(page.getByText(`${index + 1} / 5`, { exact: true })).toBeVisible()
      await expect(page).toHaveURL('http://localhost:5199' + path)
      await page
        .getByRole('button', { name: index === 4 ? 'Fertig' : /Weiter/ })
        .last()
        .click()
    }
    await expect(page).toHaveURL(/\/projects$/)
    await expect(page.getByText('Website Relaunch', { exact: true }).first()).toBeVisible()
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/onboarding')),
      page.reload(),
    ])
    await expect(page.getByText('Website Relaunch', { exact: true }).first()).toBeVisible()
    await expect(popup).not.toBeVisible()
    await page.goto('/settings')
    await page.getByRole('button', { name: /Was ist neu/ }).click()
    await expect(popup).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(popup).not.toBeVisible()
  })
})
test('Schnellerfassung speichert direkt ohne Seitenwechsel', async ({ page }) => {
  await page.goto('/projects')
  await expect(page.getByRole('button', { name: /Erfassen/ })).toBeVisible()
  for (const kind of ['Aufgabe', 'Notiz']) {
    await page.keyboard.press('Control+Shift+e')
    const dialog = page.getByRole('dialog', { name: 'Schnellerfassung' })
    await dialog.getByRole('button', { name: kind }).click()
    await dialog.getByLabel('Titel').fill('Rückruf')
    if (kind === 'Notiz') await dialog.getByLabel('Notiztext').fill('am Montag')
    const request = page.waitForRequest(
      (r) =>
        r.method() === 'POST' &&
        r.url().endsWith(kind === 'Notiz' ? '/api/notes' : '/api/action-items'),
    )
    await dialog.getByRole('button', { name: 'Speichern' }).click()
    expect((await request).postDataJSON()).toEqual(
      kind === 'Notiz' ? { title: 'Rückruf', body: 'am Montag' } : { title: 'Rückruf' },
    )
    await expect(dialog).not.toBeVisible()
    await expect(page).toHaveURL(/\/projects$/)
  }
})
test('Quartalsserie übermittelt den Nettobetrag in Cent', async ({ page }) => {
  await page.goto('/invoices')
  await page.getByRole('button', { name: /Serien verwalten/ }).click()
  await page.getByLabel('Kunde').selectOption('c1')
  await page.getByLabel('Leistung').fill('Hosting')
  await page.getByLabel('Nettobetrag').fill('49,90')
  await page.getByLabel('Rhythmus').selectOption('3')
  const request = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().endsWith('/api/invoices/plans'),
  )
  await page.getByRole('button', { name: 'Serie anlegen' }).click()
  expect((await request).postDataJSON()).toMatchObject({
    clientId: 'c1',
    description: 'Hosting',
    amountCents: 4990,
    months: 3,
  })
})
