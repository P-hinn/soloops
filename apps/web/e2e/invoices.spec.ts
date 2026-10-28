import { expect, test } from './fixtures'

/**
 * Einen Entwurf löschen.
 *
 * Die Rückfrage war `window.confirm` — und das zeigt in der Desktop-App
 * nichts an, sondern antwortet sofort mit Nein. Der Knopf sah aus, als wäre
 * er tot. Geprüft wird deshalb, dass die Rückfrage ein eigener Dialog ist und
 * der Löschauftrag erst nach dem Ja rausgeht.
 */

test('Löschen fragt im eigenen Dialog und löscht erst nach dem Ja', async ({ page }) => {
  let deleted = 0
  page.on('request', (r) => {
    if (r.method() === 'DELETE' && r.url().endsWith('/api/invoices/d1')) deleted++
  })
  await page.goto('/invoices/d1')

  await page.getByRole('button', { name: 'Löschen' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Entwurf löschen?')

  await dialog.getByRole('button', { name: 'Abbrechen' }).click()
  await expect(dialog).toBeHidden()
  expect(deleted).toBe(0)

  await page.getByRole('button', { name: 'Löschen' }).click()
  await Promise.all([
    page.waitForURL('**/invoices'),
    page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click(),
  ])
  expect(deleted).toBe(1)
})
