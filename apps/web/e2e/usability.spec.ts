import { test, expect } from './fixtures'

test('Seitenleiste merkt die kompakte Ansicht und markiert die Detailseite', async ({ page }) => {
  await page.goto('/projects/p1')
  await page.getByRole('button', { name: 'Seitenleiste einklappen' }).click()
  const link = page.getByRole('navigation').getByRole('link', { name: 'Projekte' })
  await expect(link).toHaveAttribute('aria-current', 'page')
  await expect(page.getByText('Website Relaunch', { exact: false }).first()).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Seitenleiste ausklappen' }).click()
  await expect(link).toHaveText('Projekte')
})

test('Kleines Fenster zeigt Tagesübersicht und Menü ohne horizontales Scrollen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('[data-tour=focus]')).toBeVisible()
  expect(
    await page.locator('main').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  await page.getByRole('button', { name: 'Menü öffnen' }).click()
  await page.getByRole('navigation').getByRole('link', { name: 'Einstellungen' }).click()
  await expect(page.getByRole('navigation')).toBeHidden()
  await page.getByLabel('Einstellungen filtern').fill('Passwort')
  await expect(page.getByText('Zugang und Geräte')).toBeVisible()
  await expect(page.getByText('Rechnungen stellen', { exact: true })).toBeHidden()
})

test('Suche springt per Tastatur zur Seite und filtert die Rechnungsliste', async ({ page }) => {
  await page.goto('/')
  const search = page.getByRole('combobox', { name: 'Suche', exact: true })
  await expect(search).toBeVisible()
  await page.keyboard.press('Control+k')
  await expect(search).toBeFocused()
  await search.fill('Rechn')
  await search.press('Enter')
  await page.getByLabel('Rechnungsstatus').selectOption('PAID')
  await expect(page.getByText('Keine Rechnungen für diese Auswahl.')).toBeVisible()
  await page.getByRole('button', { name: 'Zurücksetzen' }).click()
  await expect(page.getByRole('cell', { name: 'Beispiel GmbH' })).toBeVisible()
})
test.describe('Direktlinks', () => {
  test.use({
    mocks: {
      'GET /api/search': {
        hits: [
          {
            type: 'note',
            id: 'n1',
            title: 'Anforderungen',
            url: '/notes/n1',
            snippet: '<b>Text</b>',
          },
          { type: 'client', id: 'c1', title: 'Beispiel GmbH', url: '/clients/c1', snippet: '' },
        ],
      },
    },
  })
  test('Suchtreffer öffnen die passende Notiz und den Kunden', async ({ page }) => {
    await page.goto('/')
    const search = page.getByRole('combobox', { name: 'Suche', exact: true })
    await search.fill('Beispiel')
    await page.getByRole('option', { name: /Anforderungen/ }).click()
    await expect(page.getByRole('heading', { name: 'Anforderungen' })).toBeVisible()
    await search.fill('Beispiel')
    await expect(page.getByRole('option', { name: /Beispiel GmbH/ })).toBeVisible()
    await search.press('ArrowDown')
    await search.press('Enter')
    await expect(page.locator('#client-c1')).toBeVisible()
    await expect(page).toHaveURL(/clients\/c1$/)
  })
})

test('Dashboard öffnet das Formular für einen Rechnungsentwurf direkt', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '+ Rechnung aus Zeiten' }).click()
  await expect(page.getByText('Leistung von', { exact: true })).toBeVisible()
  await expect(page.locator('form input[type=date]')).toHaveCount(2)
})
