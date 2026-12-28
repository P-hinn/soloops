import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'

// Enough of a hub for the tour to find every target on the page.
const at = new Date().toISOString()
const hub = {
  projects: [{ id: 'p1', key: 'WEB', name: 'Website', status: 'ACTIVE', code: false }],
  counts: { REVIEW: 1 },
  providers: [
    {
      key: 'claude',
      configured: true,
      model: 'test-model',
      endpoint: '',
      active: 0,
      tokens: 0,
      calls: 1,
    },
  ],
  infra: {
    worker: true,
    redis: true,
    repos: [],
    workflows: [],
    runBytes: 0,
    stepBytes: 0,
    databaseBytes: 1,
  },
  more: false,
  runs: [
    {
      id: 'r1',
      goalId: null,
      goalIndex: null,
      goal: null,
      projectId: 'p1',
      taskId: null,
      title: 'Angebot entwerfen',
      state: 'REVIEW',
      plan: ['claude'],
      attempt: 1,
      error: null,
      createdAt: at,
      updatedAt: at,
      resources: [],
      trace: [],
      link: null,
    },
  ],
}

const spotlight = '.border-acid.pointer-events-none'

/**
 * The spotlight frames this step's target. Only then has the card stopped
 * moving, and a click on it lands where it was aimed.
 */
async function spotlightOn(page: Page, target: string) {
  await expect
    .poll(() =>
      page.evaluate(
        ({ hole, name }) => {
          const frame = document.querySelector(hole)?.getBoundingClientRect()
          const aim = document.querySelector(`[data-tour="${name}"]`)?.getBoundingClientRect()
          if (!frame || !aim) return 'fehlt'
          const off = [
            frame.top - (aim.top - 8),
            frame.left - (aim.left - 8),
            frame.width - (aim.width + 16),
            frame.height - (aim.height + 16),
          ]
          return off.every((d) => Math.abs(d) < 2) ? 'sitzt' : 'daneben'
        },
        { hole: spotlight, name: target },
      ),
    )
    .toBe('sitzt')
}

test.describe('Update', () => {
  test.use({ signedIn: false, mocks: { 'GET /api/agents': hub } })
  test('Neue Tour zeigt sechs Ziele, kehrt zurück und erscheint nur einmal', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('soloops.token', 'e2e-token'))
    await page.goto('/projects')
    const popup = page.getByRole('dialog', { name: 'Was ist neu?' })
    await popup.getByRole('button', { name: /Neue Tour starten/ }).click()
    const steps = [
      { path: '/agents', title: 'Was gerade passiert', target: 'hub-now' },
      { path: '/agents', title: 'Sag, was du erreichen willst', target: 'hub-goal' },
      { path: '/agents', title: 'Ziele und Tickets', target: 'hub-goals' },
      { path: '/agents', title: 'Wo Ergebnisse landen', target: 'hub-results' },
      { path: '/agents', title: 'Agenten auf diesem Mac', target: 'hub-local' },
      { path: '/settings', title: 'KI-Verbindungen', target: 'ai' },
    ]
    for (const [index, { path, title, target }] of steps.entries()) {
      await expect(page.getByText(`${index + 1} / 6`, { exact: true })).toBeVisible()
      await expect(page).toHaveURL('http://localhost:5199' + path)
      await expect(page.getByRole('heading', { level: 3, name: title, exact: true })).toBeVisible()
      await spotlightOn(page, target)
      await page
        .getByRole('button', { name: index === 5 ? 'Fertig' : /Weiter/ })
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
test.describe('Tour vor dem ersten Seitenaufbau', () => {
  test.use({ signedIn: false, mocks: { 'GET /api/agents': hub } })
  test('Der Rundgang kehrt zur Seite zurück, die beim Start noch lud', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('soloops.token', 'e2e-token'))
    // Hold the page back, so the release note is answered before it is there.
    await page.route('**/src/views/ProjectsView.vue*', async (route) => {
      await new Promise((r) => setTimeout(r, 1500))
      await route.continue()
    })
    await page.goto('/projects')
    await page
      .getByRole('dialog', { name: 'Was ist neu?' })
      .getByRole('button', { name: /Neue Tour starten/ })
      .click()
    await expect(page).toHaveURL(/\/agents$/)
    await expect(page.getByText('1 / 6', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'überspringen' }).click()
    await expect(page).toHaveURL(/\/projects$/)
  })
})
test.describe('Tour auf einer ladenden Seite', () => {
  test.use({
    signedIn: false,
    mocks: {
      'GET /api/agents': async () => {
        await new Promise((r) => setTimeout(r, 1200))
        return hub
      },
    },
  })
  test('Der Rundgang wartet auf sein Ziel, statt den Schritt zu überspringen', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('soloops.token', 'e2e-token'))
    await page.goto('/projects')
    await page
      .getByRole('dialog', { name: 'Was ist neu?' })
      .getByRole('button', { name: /Neue Tour starten/ })
      .click()
    await expect(page.getByRole('heading', { name: 'Gerade aktiv' })).toBeVisible()
    await spotlightOn(page, 'hub-now')
    await expect(page.getByText('1 / 6', { exact: true })).toBeVisible()
    await expect(
      page.getByRole('heading', { level: 3, name: 'Was gerade passiert', exact: true }),
    ).toBeVisible()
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
