import { test, expect } from './fixtures'

/**
 * The hub answers three questions at a glance: what is running, where did the
 * result go, and what is working next to soloops on this Mac.
 */
const at = new Date().toISOString()
const run = {
  goalId: null,
  goalIndex: null,
  goal: null,
  projectId: 'p1',
  taskId: null,
  attempt: 1,
  error: null,
  createdAt: at,
  updatedAt: at,
  resources: [],
  trace: [],
  link: null,
}
const done = {
  provider: 'openai',
  model: 'test-model',
  position: 0,
  attempt: 1,
  inputTokens: 10,
  outputTokens: 5,
  startedAt: at,
  endedAt: at,
  error: null,
}
const relaunch = {
  ...run,
  id: 'g1',
  goalIndex: 0,
  title: 'Relaunch planen',
  state: 'ACCEPTED',
  plan: ['claude'],
  progress: { ready: 1, total: 3 },
}
const part = (index: number, patch: object) => ({
  ...run,
  id: 't' + index,
  goalId: 'g1',
  goalIndex: index,
  goal: { title: relaunch.title },
  title: 'Ticket ' + index,
  plan: ['openai'],
  state: 'QUEUED',
  ...patch,
})
const overview = {
  projects: [{ id: 'p1', key: 'WEB', name: 'Website', status: 'ACTIVE', code: true }],
  counts: { ACCEPTED: 1, RUNNING: 1, REVIEW: 1, HANDOFF: 1, FAILED: 1, QUEUED: 1 },
  providers: ['claude', 'openai', 'grok', 'code'].map((key) => ({
    key,
    configured: true,
    model: 'test-model',
    endpoint: '',
    active: 0,
    tokens: 0,
    calls: 1,
  })),
  infra: {
    worker: true,
    redis: true,
    repos: [{ slug: 'acme/web', branch: 'main', provider: 'github', projectId: 'p1' }],
    workflows: [],
    runBytes: 0,
    stepBytes: 0,
    databaseBytes: 1,
  },
  more: false,
  runs: [
    relaunch,
    part(1, {
      title: 'Konzept',
      state: 'REVIEW',
      taskId: 'a1',
      latest: done,
      trace: [done],
    }),
    part(2, {
      title: 'Abnahmetest',
      state: 'RUNNING',
      latest: { ...done, endedAt: null },
      trace: [{ ...done, endedAt: null }],
    }),
    // A repository hand-off is always the last ticket of a goal.
    part(3, { title: 'Umsetzung', plan: ['code'] }),
    // And a manual one stands on its own.
    {
      ...run,
      id: 'h1',
      title: 'Hotfix einspielen',
      state: 'HANDOFF',
      plan: ['code'],
      link: 'https://claude.ai/code/session_demo',
      latest: { ...done, provider: 'code', model: 'Cloud-Routine' },
      trace: [{ ...done, provider: 'code', model: 'Cloud-Routine' }],
    },
    { ...run, id: 'broken', title: 'Newsletter', state: 'FAILED', plan: ['claude'], error: 'x' },
  ],
}
const detail = {
  ...overview.runs[1],
  brief: 'Schreibe das Konzept.',
  steps: [
    { ...done, id: 's1', request: 'Schreibe das Konzept.', response: 'Das fertige Konzept.' },
  ],
}

test.use({
  mocks: {
    'GET /api/agents': overview,
    'GET /api/agents/context/p1': { context: '' },
    'GET /api/agents/t1': detail,
  },
})

test('Gerade aktiv zeigt den offenen Modellaufruf und zählt, was auf mich wartet', async ({
  page,
}) => {
  await page.goto('/agents')
  const now = page.getByRole('region', { name: 'Gerade aktiv' })
  await expect(now.getByRole('button', { name: /Läuft/ })).toContainText('1')
  await expect(now.getByRole('button', { name: /Läuft/ })).toContainText('1 in der Warteschlange')
  await expect(now.getByRole('button', { name: /Wartet auf dich/ })).toContainText('2')
  await expect(now.getByRole('button', { name: /Blockiert/ })).toContainText('1')
  const work = now.getByRole('region', { name: 'soloops arbeitet an' })
  await expect(work.getByRole('button', { name: /Abnahmetest/ })).toHaveCount(1)
  await expect(work).not.toContainText('Newsletter')
  await expect(work).toContainText('ChatGPT (OpenAI) schreibt das Ergebnis · test-model')
  await expect(work).toContainText('Ziel · Relaunch planen')

  // Finished work that needs me is one click away, the running ticket is not in it.
  await expect(work.getByRole('button', { name: /^Prüfen: / })).toHaveCount(2)
  await work.getByRole('button', { name: 'Prüfen: Konzept' }).click()
  await expect(page.getByRole('dialog').getByRole('region', { name: 'Ergebnis' })).toContainText(
    'Das fertige Konzept.',
  )
  await page.keyboard.press('Escape')

  const goals = page.getByRole('region', { name: 'Ziele und Tickets' })
  await expect(goals.getByRole('article')).toHaveCount(3)
  await expect(goals).toContainText('„Abnahmetest“ läuft bei ChatGPT (OpenAI).')
  await now.getByRole('button', { name: /Blockiert/ }).click()
  await expect(goals.getByRole('article')).toHaveCount(1)
  await expect(goals).toContainText('Newsletter')
  await expect(goals).not.toContainText('Relaunch planen')
  await goals.getByRole('button', { name: /Alle zeigen/ }).click()
  await expect(goals.getByRole('article')).toHaveCount(3)
})

test('Eine Kachel zeigt genau das, was sie zählt', async ({ page }) => {
  await page.goto('/agents')
  const now = page.getByRole('region', { name: 'Gerade aktiv' })
  const goals = page.getByRole('region', { name: 'Ziele und Tickets' })
  const heading = goals.getByRole('heading', { name: 'Ziele und Tickets' })
  await expect(goals.getByRole('article')).toHaveCount(3)
  // The list a tile narrows starts below the fold.
  await expect(heading).not.toBeInViewport()

  // The goal with a result to approve also has a running ticket. Its headline
  // says "läuft" — it still has to show up behind "Wartet auf dich", next to
  // the hand-off that stands on its own.
  const waiting = now.getByRole('button', { name: /Wartet auf dich/ })
  await waiting.click()
  await expect(waiting).toHaveAttribute('aria-pressed', 'true')
  await expect(goals.getByRole('article')).toHaveCount(2)
  await expect(goals).toContainText('Relaunch planen')
  await expect(goals).toContainText('Hotfix einspielen')
  await expect(goals).not.toContainText('Newsletter')
  await expect(goals).toContainText('Zeigt nur: Wartet auf dich')
  await expect(heading).toBeInViewport()

  await page.evaluate(() => window.scrollTo(0, 0))
  await now.getByRole('button', { name: /Läuft/ }).click()
  await expect(waiting).toHaveAttribute('aria-pressed', 'false')
  await expect(goals.getByRole('article')).toHaveCount(1)
  await expect(goals).toContainText('Relaunch planen')

  // A second click on the same tile lifts the filter again.
  await page.evaluate(() => window.scrollTo(0, 0))
  await now.getByRole('button', { name: /Läuft/ }).click()
  await expect(goals.getByRole('article')).toHaveCount(3)
})

test('Suche und Statusfilter leeren weder „Gerade aktiv“ noch die Ergebnisse', async ({ page }) => {
  // The server narrows the list, as the real one does.
  await page.route('**/api/agents?*', (route) => {
    const query = new URL(route.request().url()).searchParams
    const q = query.get('q')
    const state = query.get('state')
    return route.fulfill({
      json: {
        ...overview,
        runs: overview.runs.filter(
          (r) => (!q || r.title.includes(q)) && (!state || r.state === state),
        ),
      },
    })
  })
  await page.goto('/agents')
  const goals = page.getByRole('region', { name: 'Ziele und Tickets' })
  await goals.getByLabel('Auftrag suchen').fill('Newsletter')
  await expect(goals.getByRole('article')).toHaveCount(1)
  await expect(goals).not.toContainText('Relaunch planen')

  const work = page.getByRole('region', { name: 'soloops arbeitet an' })
  await expect(work.getByRole('button', { name: /Abnahmetest/ })).toHaveCount(1)
  await expect(work.getByRole('button', { name: /^Prüfen: / })).toHaveCount(2)
  await expect(page.getByRole('region', { name: 'Ergebnisse' }).getByRole('listitem')).toHaveCount(
    2,
  )

  // A status filter leaves single tickets of a goal. The card must not call
  // the goal finished because the rest is hidden.
  await goals.getByLabel('Auftrag suchen').fill('')
  await goals.getByLabel('Nach Status filtern').selectOption('REVIEW')
  await expect(goals.getByRole('article')).toHaveCount(1)
  const card = goals.getByRole('article')
  await expect(card).toContainText('„Konzept“ wartet auf deine Abnahme.')
  await expect(work.getByRole('button', { name: /Abnahmetest/ })).toHaveCount(1)

  // Only the finished planning run matches. Its three tickets are hidden,
  // one of them still running: "Abgeschlossen" would be wrong.
  await goals.getByLabel('Nach Status filtern').selectOption('ACCEPTED')
  await expect(card).toContainText('Ausschnitt · 0 von 3 Tickets dieses Ziels sichtbar.')
  await expect(card).not.toContainText('Abgeschlossen')
})

test.describe('Verbindung weg', () => {
  // The outage is the point of this test, not a fault of the page.
  test.use({ allowRequests: [/\/api\/agents\?/], allowConsole: [/status of 503/] })

  test('Ein Verbindungsfehler schließt das offene Ergebnis nicht', async ({ page }) => {
    await page.goto('/agents')
    const opener = page
      .getByRole('region', { name: 'soloops arbeitet an' })
      .getByRole('button', { name: 'Prüfen: Konzept' })
    await opener.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Das fertige Konzept.')

    await page.route('**/api/agents?*', (route) =>
      route.fulfill({ status: 503, json: { error: 'Server nicht erreichbar' } }),
    )
    await expect(
      page.getByRole('alert').filter({ hasText: 'Server nicht erreichbar' }),
    ).toBeVisible({
      timeout: 15_000,
    })
    await expect(dialog).toContainText('Das fertige Konzept.')

    // Closing hands the keyboard back to where the reader came from.
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(opener).toBeFocused()
  })
})

test.describe('Ein Auftrag lässt sich nicht laden', () => {
  test.use({ allowRequests: [/\/api\/agents\/t1$/], allowConsole: [/status of 500/] })

  test('Die Seite sagt es und aktualisiert sich weiter', async ({ page }) => {
    await page.route('**/api/agents/t1', (route) =>
      route.fulfill({ status: 500, json: { error: 'Entschlüsseln fehlgeschlagen' } }),
    )
    await page.goto('/agents')
    const now = page.getByRole('region', { name: 'Gerade aktiv' })
    await now.getByRole('button', { name: 'Prüfen: Konzept' }).click()
    await expect(page.getByRole('alert')).toContainText(
      'Auftrag konnte nicht geladen werden: Entschlüsseln fehlgeschlagen',
    )
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // The list is not held hostage by the one assignment: the next rounds
    // arrive, and they no longer ask for it.
    let asked = 0
    await page.route('**/api/agents/t1', (route) => {
      asked++
      return route.fulfill({ status: 500, json: { error: 'x' } })
    })
    await page.route('**/api/agents?*', (route) =>
      route.fulfill({ json: { ...overview, counts: { ...overview.counts, FAILED: 7 } } }),
    )
    await expect(now.getByRole('button', { name: /Blockiert/ })).toContainText('7', {
      timeout: 15_000,
    })
    expect(asked).toBe(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
})

test('Ein verborgenes Fenster fragt nicht weiter und holt beim Zeigen sofort auf', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let hidden = false
    Object.defineProperty(document, 'hidden', { get: () => hidden })
    Object.assign(window, {
      __show: (visible: boolean) => {
        hidden = !visible
        document.dispatchEvent(new Event('visibilitychange'))
      },
    })
  })
  let requests = 0
  await page.route('**/api/agents?*', (route) => {
    requests++
    return route.fulfill({ json: overview })
  })
  const show = (visible: boolean) =>
    page.evaluate((v) => (window as never as { __show: (v: boolean) => void }).__show(v), visible)
  await page.goto('/agents')
  await expect(page.getByRole('region', { name: 'Gerade aktiv' })).toBeVisible()

  await show(false)
  const before = requests
  // Longer than one round of six seconds.
  await page.waitForTimeout(8000)
  expect(requests).toBe(before)

  await show(true)
  await expect.poll(() => requests, { timeout: 3000 }).toBeGreaterThan(before)
  // And the regular rounds are back.
  const resumed = requests
  await expect.poll(() => requests, { timeout: 10_000 }).toBeGreaterThan(resumed)
})

test('Ein gelöschter Auftrag schließt seinen Dialog', async ({ page }) => {
  await page.goto('/agents')
  await page
    .getByRole('region', { name: 'soloops arbeitet an' })
    .getByRole('button', { name: 'Prüfen: Konzept' })
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Das fertige Konzept.')
  await page.route('**/api/agents/t1', (route) =>
    route.fulfill({ status: 404, json: { error: 'Nicht gefunden' } }),
  )
  await expect(dialog).toHaveCount(0, { timeout: 15_000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('Der laufende Auftrag ist aufgeklappt, andere lassen sich öffnen', async ({ page }) => {
  await page.goto('/agents')
  const goals = page.getByRole('region', { name: 'Ziele und Tickets' })
  const busy = goals.getByRole('article').filter({ hasText: 'Relaunch planen' })
  const failed = goals.getByRole('article').filter({ hasText: 'Newsletter' })
  await expect(busy.getByRole('region', { name: 'Ablauf des Auftrags' })).toBeVisible()
  await expect(busy.getByRole('listitem')).toHaveCount(4)
  await expect(failed.getByRole('region', { name: 'Ablauf des Auftrags' })).toHaveCount(0)
  await failed.getByRole('button', { name: 'Ablauf zeigen' }).click()
  await expect(failed.getByRole('listitem')).toHaveCount(1)
  // The choice survives the next refresh of the list. The refresh is
  // recognisable: from now on the server reports another count.
  await page.route('**/api/agents?*', (route) =>
    route.fulfill({ json: { ...overview, counts: { ...overview.counts, FAILED: 7 } } }),
  )
  await expect(
    page.getByRole('region', { name: 'Gerade aktiv' }).getByRole('button', { name: /Blockiert/ }),
  ).toContainText('7', { timeout: 15_000 })
  await expect(failed.getByRole('button', { name: 'Ablauf verbergen' })).toBeVisible()
  await expect(failed.getByRole('listitem')).toHaveCount(1)
})

test('Ein aufgeklapptes Ziel klappt nicht zu, wenn ein anderes dringender wird', async ({
  page,
}) => {
  await page.goto('/agents')
  const goals = page.getByRole('region', { name: 'Ziele und Tickets' })
  const busy = goals.getByRole('article').filter({ hasText: 'Relaunch planen' })
  await expect(busy.getByRole('region', { name: 'Ablauf des Auftrags' })).toBeVisible()

  // The running ticket finishes. The failed assignment is now the urgent one.
  await page.route('**/api/agents?*', (route) =>
    route.fulfill({
      json: {
        ...overview,
        counts: { ...overview.counts, RUNNING: 0, REVIEW: 2 },
        runs: overview.runs.map((r) =>
          r.id === 't2' ? { ...r, state: 'REVIEW', latest: done, trace: [done] } : r,
        ),
      },
    }),
  )
  await expect(busy).toContainText(
    '2 Ergebnisse warten auf deine Abnahme. „Umsetzung“ wartet auf einen freien Worker.',
    { timeout: 15_000 },
  )
  await expect(busy.getByRole('region', { name: 'Ablauf des Auftrags' })).toBeVisible()
  await expect(
    goals
      .getByRole('article')
      .filter({ hasText: 'Newsletter' })
      .getByRole('region', { name: 'Ablauf des Auftrags' }),
  ).toBeVisible()
})

test('Ergebnisse nennen ihren Ablageort und führen dorthin', async ({ page }) => {
  await page.goto('/agents')
  const results = page.getByRole('region', { name: 'Ergebnisse' })
  await expect(results.getByRole('listitem')).toHaveCount(2)
  const code = results.getByRole('listitem').filter({ hasText: 'Hotfix einspielen' })
  await expect(code).toContainText(
    'An Claude Code übergeben · die Sitzung arbeitet extern weiter und legt Branch oder Pull Request in acme/web an',
  )
  // A hand-off is not a finished result: soloops cannot see the session end.
  await expect(code).toContainText('soloops sieht nicht, wann die Sitzung fertig ist')
  const session = code.getByRole('link', { name: /Claude-Code-Sitzung zu Hotfix einspielen/ })
  await expect(session).toHaveAttribute('href', 'https://claude.ai/code/session_demo')
  await expect(session).toHaveAttribute('rel', /noopener/)
  const text = results.getByRole('listitem').filter({ hasText: 'Konzept' })
  await expect(text).toContainText('Text in soloops · verknüpft mit dem Board-Ticket')
  await expect(text).not.toContainText('soloops sieht nicht')
  await expect(text.getByRole('link', { name: /Board-Ticket zu Konzept/ })).toHaveAttribute(
    'href',
    '/tasks?task=a1',
  )
  // Work that is still running or waiting is not a result yet.
  await expect(results).not.toContainText('Abnahmetest')
  await expect(results).not.toContainText('Umsetzung')

  await text.getByRole('button', { name: 'Ergebnis prüfen: Konzept' }).click()
  const outcome = page.getByRole('dialog').getByRole('region', { name: 'Ergebnis' })
  await expect(outcome).toContainText('Das fertige Konzept.')
  await expect(outcome).toContainText('ist mit dem Board-Ticket verknüpft')
  await expect(outcome.getByRole('button', { name: 'Als Datei laden' })).toBeVisible()
  const download = page.waitForEvent('download')
  await outcome.getByRole('button', { name: 'Als Datei laden' }).click()
  expect((await download).suggestedFilename()).toBe('konzept.md')
})

test('Im Browser erklärt die Mac-Ansicht, warum sie leer ist', async ({ page }) => {
  await page.goto('/agents')
  const local = page.getByRole('region', { name: 'Auf diesem Mac' })
  await expect(local).toContainText('Nur in der Mac-App sichtbar')
  await expect(local.getByLabel('Browser-Tabs einbeziehen')).toHaveCount(0)
  // Nobody looked, so the tile shows no number: a zero would claim that
  // nothing is working on this Mac.
  const tile = page
    .getByRole('region', { name: 'Gerade aktiv' })
    .getByRole('button', { name: /Auf diesem Mac/ })
  await expect(tile).toContainText('–')
  await expect(tile).toContainText('nur in der Mac-App')
  await expect(tile).not.toContainText('0')
})

test('In der Mac-App erscheinen die Agenten außerhalb von soloops', async ({ page }) => {
  await page.addInitScript(() => {
    const calls: unknown[] = []
    Object.assign(window, {
      __calls: calls,
      __TAURI__: {
        core: {
          invoke: async (command: string, args: { browsers: boolean }) => {
            calls.push([command, args])
            return {
              scannedAt: Date.now(),
              sources: [
                { key: 't3', name: 'T3 Code', state: 'ok', note: 'Laufende Threads' },
                {
                  key: 'browser',
                  name: 'Browser-Tabs',
                  state: args.browsers ? 'ok' : 'off',
                  note: args.browsers ? 'Chrome' : 'Ausgeschaltet.',
                },
              ],
              sessions: [
                {
                  source: 't3',
                  tool: 'T3 Code · Codex',
                  title: 'Pakete aktualisieren',
                  place: 'webshop',
                  status: 'busy',
                  since: Date.now() - 125_000,
                },
                {
                  source: 'claude-code',
                  tool: 'Claude Code · Claude-App',
                  title: 'Landingpage erweitern',
                  place: 'portfolio',
                  status: 'idle',
                  since: null,
                },
                {
                  source: 'claude-code',
                  tool: 'Claude Code · Terminal',
                  title: 'Migration prüfen',
                  place: 'soloops',
                  status: 'waiting',
                  since: null,
                },
                {
                  source: 'app',
                  tool: 'Grok Bot',
                  title: 'Geöffnet',
                  place: null,
                  status: 'open',
                  since: null,
                },
                ...(args.browsers
                  ? [
                      {
                        source: 'browser',
                        tool: 'ChatGPT · Chrome',
                        title: 'Angebot prüfen',
                        place: null,
                        status: 'open',
                        since: null,
                      },
                    ]
                  : []),
              ],
            }
          },
        },
      },
    })
  })
  await page.goto('/agents')
  const local = page.getByRole('region', { name: 'Auf diesem Mac' })
  await expect(
    local.getByRole('listitem').filter({ hasText: 'Pakete aktualisieren' }),
  ).toContainText(/T3 Code · Codex · webshop.*Arbeitet.*seit 2 min/)
  await expect(local.getByRole('listitem').filter({ hasText: 'Landingpage' })).toContainText(
    'Bereit',
  )
  await expect(local.getByRole('listitem').filter({ hasText: 'Grok Bot' })).toContainText('Offen')
  await expect(local.getByRole('listitem').filter({ hasText: 'Migration prüfen' })).toContainText(
    'Wartet',
  )
  await expect(local).toContainText('1 Agent arbeitet · 1 wartet auf dich')
  const tile = page
    .getByRole('region', { name: 'Gerade aktiv' })
    .getByRole('button', { name: /Auf diesem Mac/ })
  await expect(tile).toContainText('1')
  await expect(tile).toContainText('1 wartet auf dich')
  await expect(local).not.toContainText('Angebot prüfen')

  // Browser tabs are read only after the switch is set, and the choice sticks.
  expect(await page.evaluate(() => (window as never as { __calls: unknown[] }).__calls[0])).toEqual(
    ['local_agents', { browsers: false }],
  )
  await local.getByLabel('Browser-Tabs einbeziehen').check()
  await expect(local.getByRole('listitem').filter({ hasText: 'Angebot prüfen' })).toContainText(
    'ChatGPT · Chrome',
  )
  await page.reload()
  await expect(local.getByLabel('Browser-Tabs einbeziehen')).toBeChecked()
  await expect(local).toContainText('Angebot prüfen')
})

test('Solange die Mac-App noch nachsieht, steht keine Zahl da', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { __TAURI__: { core: { invoke: () => new Promise(() => {}) } } })
  })
  await page.goto('/agents')
  await expect(page.getByRole('region', { name: 'Auf diesem Mac' })).toContainText('Sehe nach')
  const tile = page
    .getByRole('region', { name: 'Gerade aktiv' })
    .getByRole('button', { name: /Auf diesem Mac/ })
  await expect(tile).toContainText('–')
  await expect(tile).toContainText('wird geprüft')
})

test('Kann die Mac-App nicht nachsehen, ist das kein Update-Hinweis', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __TAURI__: {
        core: { invoke: () => Promise.reject('Nur die soloops-Oberfläche darf das abfragen.') },
      },
    })
  })
  await page.goto('/agents')
  const local = page.getByRole('region', { name: 'Auf diesem Mac' })
  await expect(local.getByRole('status')).toContainText('Die Mac-App konnte gerade nicht nachsehen')
  await expect(local).toContainText('Nur die soloops-Oberfläche darf das abfragen.')
  await expect(local).not.toContainText('Diese Version der Mac-App')
  const tile = page
    .getByRole('region', { name: 'Gerade aktiv' })
    .getByRole('button', { name: /Auf diesem Mac/ })
  await expect(tile).toContainText('–')
  await expect(tile).toContainText('Abfrage fehlgeschlagen')
})

test('Eine unlesbare Quelle wird nicht zu „niemand arbeitet“', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __TAURI__: {
        core: {
          invoke: async () => ({
            scannedAt: Date.now(),
            sources: [
              {
                key: 't3',
                name: 'T3 Code',
                state: 'error',
                note: 'Thread-Datenbank nicht lesbar.',
              },
              { key: 'claude-code', name: 'Claude Code', state: 'ok', note: 'Terminal' },
            ],
            sessions: [
              {
                source: 'app',
                tool: 'Claude-App',
                title: 'Geöffnet',
                place: null,
                status: 'open',
                since: null,
              },
            ],
          }),
        },
      },
    })
  })
  await page.goto('/agents')
  const local = page.getByRole('region', { name: 'Auf diesem Mac' })
  await expect(local.getByRole('listitem').filter({ hasText: 'Claude-App' })).toContainText('Offen')
  await expect(local).toContainText('Nicht alles lesbar')
  await expect(local).not.toContainText('Gerade arbeitet keiner')
  const tile = page
    .getByRole('region', { name: 'Gerade aktiv' })
    .getByRole('button', { name: /Auf diesem Mac/ })
  await expect(tile).toContainText('–')
  await expect(tile).toContainText('Quelle nicht lesbar')
})

test('Eine ältere Mac-App sagt, dass sie aktualisiert werden muss', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __TAURI__: { core: { invoke: () => Promise.reject(new Error('not allowed')) } },
    })
  })
  await page.goto('/agents')
  const local = page.getByRole('region', { name: 'Auf diesem Mac' })
  await expect(local.getByRole('status')).toContainText(
    'Diese Version der Mac-App kann das noch nicht',
  )
  await expect(local.getByLabel('Browser-Tabs einbeziehen')).toHaveCount(0)
  await expect(
    page
      .getByRole('region', { name: 'Gerade aktiv' })
      .getByRole('button', { name: /Auf diesem Mac/ }),
  ).toContainText('App aktualisieren')
})
