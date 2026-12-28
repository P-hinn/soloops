import { test, expect } from './fixtures'
const goal = {
  id: 'g1',
  goalIndex: 0,
  title: 'Relaunch planen',
  state: 'ACCEPTED',
  plan: ['claude'],
  projectId: 'p1',
  progress: { ready: 1, total: 2 },
  updatedAt: new Date().toISOString(),
}
const ticket = {
  ...goal,
  id: 't1',
  goalIndex: 1,
  goalId: 'g1',
  goal: { title: goal.title },
  state: 'REVIEW',
  taskId: 'a1',
  title: 'Konzept',
  latest: { model: 'test-model', provider: 'openai' },
  resources: ['board'],
  trace: [
    {
      position: 0,
      attempt: 1,
      provider: 'openai',
      model: 'test-model',
      inputTokens: 110,
      outputTokens: 24,
      endedAt: goal.updatedAt,
    },
  ],
}
test.use({
  mocks: {
    'GET /api/agents': {
      projects: [{ id: 'p1', name: 'Website', code: true }],
      counts: { ACCEPTED: 1 },
      providers: ['claude', 'openai', 'grok'].map((key) => ({
        key,
        configured: true,
        model: 'test-model',
        tokens: 0,
        calls: 1,
      })),
      infra: {
        worker: true,
        redis: true,
        repos: [],
        workflows: [],
        runBytes: 0,
        stepBytes: 0,
        databaseBytes: 1,
      },
      runs: [
        ticket,
        goal,
        {
          ...ticket,
          id: 't2',
          goalIndex: 2,
          title: 'Prüfung',
          state: 'QUEUED',
          latest: null,
          trace: [],
          resources: [],
        },
      ],
    },
    'GET /api/agents/context/p1': { context: 'Projektwissen' },
    'GET /api/agents/g1': {
      ...goal,
      brief: 'Relaunch planen',
      steps: [],
      attempt: 1,
      createdAt: goal.updatedAt,
      tickets: [{ ...ticket, brief: 'Modellwahl: Konzeptarbeit' }],
    },
    'GET /api/agents/t1': {
      ...ticket,
      brief: 'Modellwahl: Konzeptarbeit',
      steps: [],
      attempt: 1,
      createdAt: goal.updatedAt,
    },
    'POST /api/agents/goals': { id: 'g1' },
  },
})
test('Ziel nutzt Projektwissen und nur freigegebene Anbieter', async ({ page }) => {
  await page.goto('/agents?project=p1')
  await page.getByLabel('Was möchtest du erreichen?').fill('Relaunch planen')
  await page.getByText('Für Grok Bot kopieren').click()
  await expect(page.getByLabel('Vorschau für Grok Bot')).toHaveValue(
    'Relaunch planen\n\nProjektkontext:\nProjektwissen',
  )
  await page.getByText(/Website · Kontext/).click()
  await expect(page.getByLabel('Projektkontext')).toHaveValue('Projektwissen')
  await expect(page.getByLabel(/Grok ·/)).not.toBeChecked()
  await page.getByLabel('Offene Aufgaben').check()
  await page.getByLabel(/Grok ·/).check()
  await page.getByLabel(/Grok ·/).uncheck()
  const request = page.waitForRequest((r) => r.url().endsWith('/api/agents/goals'))
  await page.getByRole('button', { name: /Ziel starten/ }).click()
  expect((await request).postDataJSON()).toMatchObject({
    objective: 'Relaunch planen',
    context: 'Projektwissen',
    projectId: 'p1',
    allowed: ['claude', 'openai'],
    resources: ['board'],
  })
  await expect(page.getByText('1 / 2 Ergebnisse')).toBeVisible()
  await page.getByRole('button', { name: /Plan ansehen/ }).click()
  await expect(page.getByRole('dialog')).toContainText('Modellwahl: Konzeptarbeit')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /1 · Konzept/ }).click()
  await expect(page.getByText('Modellwahl: Konzeptarbeit')).toBeVisible()
  await expect(page.getByRole('link', { name: /Zum Ticket/ })).toHaveAttribute(
    'href',
    '/tasks?task=a1',
  )
})

test('Fehlgeschlagene Planung zeigt fehlende Verbrauchsdaten und erklärt ältere Fehler', async ({
  page,
}) => {
  const error = 'Antwort abgebrochen oder unvollständig. Auftrag eingrenzen.'
  await page.route('**/api/agents/g1', (route) =>
    route.fulfill({
      json: {
        ...goal,
        state: 'FAILED',
        error,
        brief: 'Relaunch planen',
        attempt: 1,
        createdAt: goal.updatedAt,
        steps: [
          {
            id: 's1',
            provider: 'claude',
            model: 'test-model',
            position: 0,
            attempt: 1,
            startedAt: goal.updatedAt,
            endedAt: goal.updatedAt,
            error,
          },
        ],
      },
    }),
  )
  await page.goto('/agents')
  await expect(page.getByText('3 Aufrufe · Tokenverbrauch unbekannt')).toBeVisible()
  await page.getByRole('button', { name: /Plan ansehen/ }).click()
  const alert = page.getByRole('dialog').getByRole('alert')
  await expect(alert).toContainText('Keine Tickets erstellt')
  await expect(alert).toContainText('Der genaue Grund wurde bei diesem Versuch nicht gespeichert.')
  await expect(page.getByText(error)).toHaveCount(0)
})

test('Auftragskarte zeigt nur beteiligte Dienste und öffnet das Ticket', async ({ page }) => {
  await page.goto('/agents')
  const flow = page.getByRole('region', { name: 'Ablauf des Auftrags' })
  await expect(flow.getByRole('listitem')).toHaveCount(3)
  await expect(flow).toContainText('Offene Aufgaben · abgerufen')
  await expect(flow).toContainText('134 gemeldete Tokens')
  await expect(flow).not.toContainText('Grok')
  await flow.getByRole('button', { name: /Konzept/ }).click()
  await expect(page.getByRole('dialog')).toContainText('Modellwahl: Konzeptarbeit')
})
