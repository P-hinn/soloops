import { test, expect } from './fixtures'

test.use({
  mocks: {
    'PUT /api/agents/routines/p1': [
      { id: 'p1', key: 'WEB', name: 'Website', managed: false, trigger: 'trig_test' },
    ],
  },
})

test('KI-Verbindungen sind direkt auffindbar und speichern pro Anbieter und Projekt', async ({
  page,
}) => {
  await page.goto('/settings')
  await page.getByLabel('Einstellungen filtern').fill('ChatGPT')
  const panel = page.getByRole('region', { name: 'KI-Verbindungen' })
  await expect(panel.getByText('Schlüssel hinterlegt', { exact: true })).toBeVisible()
  await expect(panel.getByLabel('Grok API')).toBeVisible()
  for (const [name, url] of [
    ['Anthropic', 'https://platform.claude.com/settings/keys'],
    ['OpenAI', 'https://platform.openai.com/api-keys'],
    ['xAI', 'https://console.x.ai/'],
  ] as const) {
    await expect(panel.getByRole('link', { name: 'Bei ' + name + ' anmelden' })).toHaveAttribute(
      'href',
      url,
    )
  }
  const key = panel.getByLabel('OpenAI API')
  await key.fill('sample-test-key')
  const patch = page.waitForRequest(
    (r) => r.method() === 'PATCH' && r.url().endsWith('/api/settings'),
  )
  await panel.getByRole('button', { name: 'Speichern', exact: true, disabled: false }).click()
  expect((await patch).postDataJSON()).toEqual({ 'keys.openai': 'sample-test-key' })
  await panel.getByRole('combobox', { name: 'Projekt' }).selectOption('p1')
  await panel.getByLabel('Trigger-ID').fill('trig_test')
  await panel.getByLabel('Trigger-Token').fill('sample-test-token')
  await panel.getByRole('button', { name: 'Routine speichern' }).click()
  await expect(panel.getByText('Routine gespeichert.')).toBeVisible()
  await expect(panel.getByLabel('Trigger-Token')).toHaveValue('')
})

test('Mac-App öffnet das gewählte Anbieterportal über die native Brücke', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __TAURI__: {
        core: {
          invoke: (cmd: string, args: unknown) => {
            if (cmd === 'open_provider_portal') document.body.dataset.portal = JSON.stringify(args)
            return Promise.resolve({})
          },
        },
      },
    })
  })
  await page.goto('/settings')
  await page.getByRole('link', { name: 'Bei OpenAI anmelden' }).click()
  await expect(page.locator('body')).toHaveAttribute(
    'data-portal',
    JSON.stringify({ provider: 'openai' }),
  )
})

test('Modellwahl lädt Kontoliste und speichert nur das ausgewählte Modell', async ({ page }) => {
  await page.goto('/settings')
  const panel = page.getByRole('region', { name: 'KI-Verbindungen' })
  for (const name of ['Anthropic-Modell', 'OpenAI-Modell', 'Grok-Modell']) {
    await expect(panel.getByRole('combobox', { name })).toBeVisible()
  }
  await panel.getByRole('button', { name: 'Modelle vom Anbieter laden' }).click()
  const select = panel.getByRole('combobox', { name: 'Anthropic-Modell' })
  await expect(select).toHaveValue('claude-original')
  await select.selectOption('claude-test')
  const patch = page.waitForRequest(
    (r) => r.method() === 'PATCH' && r.url().endsWith('/api/settings'),
  )
  await panel.getByRole('button', { name: 'Speichern', exact: true, disabled: false }).click()
  expect((await patch).postDataJSON()).toEqual({ 'keys.anthropicModel': 'claude-test' })
})

test('Opus und Astra stehen direkt zur Auswahl und speichern die API-IDs', async ({ page }) => {
  await page.goto('/settings')
  for (const [label, name, id] of [
    ['Anthropic-Modell', 'Claude Opus 5.6', 'claude-opus-5-6'],
    ['OpenAI-Modell', 'GPT-6.3 Astra', 'gpt-6.3-astra'],
  ] as const) {
    const select = page.getByRole('combobox', { name: label })
    await expect(select.locator('option').first()).toHaveText(name)
    await select.selectOption({ label: name })
    await expect(select).toHaveValue(id)
  }
  const patch = page.waitForRequest(
    (r) => r.method() === 'PATCH' && r.url().endsWith('/api/settings'),
  )
  await page
    .getByRole('region', { name: 'KI-Verbindungen' })
    .getByRole('button', { name: 'Speichern', exact: true, disabled: false })
    .first()
    .click()
  expect((await patch).postDataJSON()).toEqual({ 'keys.anthropicModel': 'claude-opus-5-6' })
})
