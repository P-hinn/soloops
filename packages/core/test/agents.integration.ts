/** Requires an empty, migrated, disposable PostgreSQL test DB and Redis. No network calls to providers. */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { agentInput } from '@soloops/shared'

const database = new URL(process.env.DATABASE_URL ?? '')
assert.match(database.pathname, /test$/, 'Use a disposable database ending in test')
const projectId = randomUUID()
Object.assign(process.env, {
  ANTHROPIC_API_KEY: 'fake-anthropic',
  ANTHROPIC_MODEL: 'claude-opus-5-6',
  OPENAI_API_KEY: 'fake-openai',
  OPENAI_MODEL: 'gpt-6.3-astra',
  XAI_API_KEY: 'fake-grok-api',
  SOLOOPS_CODE_ROUTINES: JSON.stringify({
    [projectId]: { trigger: 'trig_abc', token: 'fake-routine-token' },
  }),
})
const { prisma, initSync } = await import('../src/db.js')
const { submitRun, actOnRun, runDetail, overview } = await import('../src/services/agentRuns.js')
const { processOne, recoverRuns } = await import('../src/services/agentWorker.js')
const { connection } = await import('../src/queue.js')
const input = () =>
  agentInput.parse({
    id: randomUUID(),
    plan: ['claude', 'openai', 'grok'],
    start: true,
    projectId,
    title: 'Integration',
    brief: 'brief-marker',
    ticket: false,
  })
const calls: { url: string; prompt: string }[] = []
const send: typeof fetch = async (url, options) => {
  const body = JSON.parse(String(options?.body))
  calls.push({ url: String(url), prompt: body.input ?? body.messages?.[0].content ?? body.text })
  if (String(url).endsWith('/fire'))
    return Response.json({ claude_code_session_url: 'https://claude.ai/code/session_test' })
  const text = 'answer-marker-' + calls.length
  const usage = { input_tokens: 14, output_tokens: 6 }
  if (body.messages) return Response.json({ content: [{ type: 'text', text }], usage })
  return Response.json({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
    usage,
  })
}

try {
  await initSync('api')
  assert.equal(await prisma.agentRun.count(), 0, 'Run only in an empty test database')
  await prisma.project.create({ data: { id: projectId, name: 'Agent Test', key: projectId } })
  const { listTextModels } = await import('../src/ai/providers.js')
  for (const [provider, model, key] of [
    ['claude', 'claude-test', 'fake-anthropic'],
    ['openai', 'gpt-test', 'Bearer fake-openai'],
    ['grok', 'grok-test', 'Bearer fake-grok-api'],
  ] as const) {
    const ids = await listTextModels(provider, async (url, opts) => {
      assert.equal(new URL(String(url)).pathname, '/v1/models')
      assert.equal(
        new Headers(opts?.headers).get(provider === 'claude' ? 'x-api-key' : 'authorization'),
        key,
      )
      return Response.json({ data: [{ id: model }, { id: model }, { id: 'gpt-image-1' }] })
    })
    assert.deepEqual(ids, [model])
  }
  await assert.rejects(
    listTextModels('grok', async () => new Response('private', { status: 403 })),
    /Modellliste/,
  )
  console.log('ok - model discovery, filtering and controlled provider errors')
  const draft = { ...input(), start: false, ticket: true }
  await submitRun(draft)
  await submitRun({ ...draft, start: true })
  assert.equal(await processOne(send), false)
  assert.equal(await prisma.actionItem.count({ where: { projectId } }), 1)
  await actOnRun(draft.id, 'start')
  const workers = await Promise.all([processOne(send), processOne(send)])
  assert.equal(workers.filter(Boolean).length, 1)
  assert.deepEqual(
    calls.map((c) => new URL(c.url).hostname),
    ['api.anthropic.com', 'api.openai.com', 'api.x.ai'],
  )
  assert.match(calls[1]!.prompt, /answer-marker-1/)
  assert.match(calls[2]!.prompt, /answer-marker-2/)
  const stored = await prisma.agentRun.findUniqueOrThrow({
    where: { id: draft.id },
    include: { steps: true },
  })
  assert.doesNotMatch(JSON.stringify(stored), /brief-marker|answer-marker|fake-/)
  const view = await overview({ projectId, take: 5 })
  assert.equal(view.counts.REVIEW, 1)
  assert.equal(
    view.providers.reduce((sum, p) => sum + p.tokens, 0),
    60,
  )
  assert.doesNotMatch(JSON.stringify(view), /brief-marker|answer-marker|fake-/)
  const detail = await runDetail(draft.id)
  assert.equal(detail.steps[2]!.request, calls[2]!.prompt)
  assert.equal(detail.steps[2]!.response, 'answer-marker-3')
  await actOnRun(draft.id, 'accept', true)
  assert.ok((await prisma.actionItem.findUniqueOrThrow({ where: { id: detail.taskId! } })).done)
  await assert.rejects(actOnRun(draft.id, 'retry'))
  console.log(
    'ok - draft replay, atomic ticket, exclusive claim, trace, encryption, review and completion',
  )

  const retry = input()
  await submitRun(retry)
  const failure = async () => new Response('private-provider-error', { status: 429 })
  await processOne((url, opts) => (String(url).includes('openai') ? failure() : send(url, opts)))
  const failed = await runDetail(retry.id)
  assert.equal(failed.state, 'FAILED')
  assert.match(failed.error!, /429/)
  assert.doesNotMatch(JSON.stringify(failed), /private-provider-error/)
  await actOnRun(retry.id, 'retry')
  await processOne(send)
  const resumed = await runDetail(retry.id)
  assert.deepEqual(
    resumed.steps.map((s) => s.position),
    [0, 1, 1, 2],
  )
  assert.equal(resumed.state, 'REVIEW')
  assert.equal(resumed.attempt, 2)
  const limited = input()
  await submitRun(limited)
  for (let n = 0; n < 3; n++) {
    if (n) await actOnRun(limited.id, 'retry')
    await processOne(failure)
  }
  await assert.rejects(actOnRun(limited.id, 'retry'))
  console.log('ok - failure redaction, resume and retry limit')

  const stopped = input()
  await submitRun(stopped)
  await processOne(async (url, opts) => {
    await actOnRun(stopped.id, 'stop')
    return send(url, opts)
  })
  const record = await runDetail(stopped.id)
  assert.equal(record.state, 'STOPPED')
  assert.equal(record.steps.length, 1)
  assert.ok(record.steps[0]!.response)
  const lost = input()
  await submitRun(lost)
  await prisma.agentRun.update({
    where: { id: lost.id },
    data: { state: 'RUNNING', updatedAt: new Date(0) },
  })
  await recoverRuns()
  assert.equal((await runDetail(lost.id)).state, 'FAILED')
  assert.equal(await processOne(send), false)
  console.log('ok - stop during dispatch and interrupted worker never auto-resend')

  assert.throws(() => agentInput.parse({ ...input(), plan: ['code', 'grok'], ticket: true }))
  const handoff = agentInput.parse({ ...input(), plan: ['code'], ticket: true })
  await submitRun(handoff)
  await processOne(send)
  assert.match(calls.at(-1)!.url, /routines\/trig_abc\/fire$/)
  assert.equal((await runDetail(handoff.id)).state, 'HANDOFF')
  const listed = (await overview({ projectId, take: 50 })).runs
  assert.equal(listed.find((r) => r.id === handoff.id)?.link, 'https://claude.ai/code/session_test')
  // Only the address of a hand-off is listed. Text results stay sealed.
  assert.ok(listed.filter((r) => r.id !== handoff.id).every((r) => r.link === null))
  assert.ok(listed.every((r) => r.trace.every((step) => step.startedAt instanceof Date)))
  // Whatever the hand-off step holds, only a session address may be listed —
  // and a box that cannot be opened must not break the list for everyone.
  const { seal } = await import('../src/services/secretbox.js')
  const sealedLink = await prisma.agentStep.findFirstOrThrow({
    where: { runId: handoff.id, provider: 'code' },
    select: { id: true, responseBox: true },
  })
  const linkWith = async (responseBox: string) => {
    await prisma.agentStep.update({ where: { id: sealedLink.id }, data: { responseBox } })
    const rows = (await overview({ projectId, take: 50 })).runs
    assert.ok(rows.length > 1)
    return rows.find((r) => r.id === handoff.id)?.link
  }
  assert.equal(await linkWith(seal('Vertraulicher Text statt Adresse')), null)
  assert.equal(await linkWith(seal('https://claude.ai/code/x?next=https://evil.example')), null)
  assert.equal(await linkWith(seal('https://evil.example/claude.ai/code/x')), null)
  assert.equal(await linkWith('kein.gültiges.Siegel'), null)
  assert.equal(await linkWith('kaputt'), null)
  assert.equal(await linkWith(sealedLink.responseBox!), 'https://claude.ai/code/session_test')
  console.log('ok - overview lists only a validated session address and survives a broken box')
  const { submitGoal, projectContext } = await import('../src/services/agentGoals.js')
  const goal = {
    id: randomUUID(),
    objective: 'Landingpage entwickeln',
    projectId,
    context: 'Kontextmarker',
    allowed: ['claude', 'openai'] as ('claude' | 'openai')[],
  }
  const ticket = {
    title: 'Konzept',
    prompt: 'Erstelle ein Konzept',
    reason: 'Konzeption',
    provider: 'openai',
  }
  const planner = (plan: unknown) => async () =>
    Response.json({ content: [{ type: 'text', text: JSON.stringify(plan) }] })
  await submitGoal(goal)
  await submitGoal(goal)
  await processOne(planner([ticket, { ...ticket, provider: 'claude', title: 'Endfassung' }]))
  const children = await prisma.agentRun.findMany({
    where: { goalId: goal.id },
    orderBy: { goalIndex: 'asc' },
  })
  assert.equal(children.length, 2)
  assert.match((await runDetail(goal.id)).tickets[0]!.brief, /Modellwahl: Konzeption/)
  assert.ok(children.every((r) => r.taskId))
  await processOne(async (url, opts) => {
    assert.equal(await processOne(send), false)
    return send(url, opts)
  })
  const answer = 'answer-marker-' + calls.length
  assert.match(calls.at(-1)!.prompt, /Kontextmarker/)
  await processOne(send)
  assert.ok(calls.at(-1)!.prompt.includes(answer))
  assert.ok(!(await projectContext(projectId)).context.includes(answer))
  await actOnRun(children[0]!.id, 'accept')
  assert.ok((await projectContext(projectId)).context.includes(answer))
  const scoped = {
    ...goal,
    id: randomUUID(),
    resources: ['board', 'ci', 'workflows'] as ('board' | 'ci' | 'workflows')[],
  }
  await submitGoal(scoped)
  await processOne(
    planner([
      { ...ticket, resources: ['board'] },
      { ...ticket, resources: ['ci', 'workflows'] },
    ]),
  )
  await prisma.actionItem.create({ data: { projectId, title: 'new-board-entry' } })
  await prisma.actionItem.create({ data: { title: 'foreign-entry' } })
  await prisma.pipelineRepo.create({
    data: { projectId, provider: 'GITHUB', slug: 'test/current' },
  })
  await prisma.automationFlow.create({
    data: { projectId, active: true, name: 'project-flow', n8nId: randomUUID() },
  })
  await processOne(send)
  assert.match(calls.at(-1)!.prompt, /new-board-entry/)
  assert.doesNotMatch(calls.at(-1)!.prompt, /foreign-entry|project-flow|test\/current/)
  await processOne(send)
  assert.match(calls.at(-1)!.prompt, /project-flow/)
  assert.match(calls.at(-1)!.prompt, /test\/current/)
  assert.doesNotMatch(calls.at(-1)!.prompt, /new-board-entry/)
  const scopedRows = (await overview({ projectId, take: 50 })).runs.filter(
    (r) => r.goalId === scoped.id,
  )
  assert.equal(scopedRows.length, 2)
  assert.ok(
    scopedRows.every(
      (r) => r.trace.length === 1 && !JSON.stringify(r.trace).includes('project-flow'),
    ),
  )
  const denied = { ...goal, id: randomUUID() }
  await submitGoal(denied)
  await processOne(planner([{ ...ticket, resources: ['board'] }]))
  assert.equal((await runDetail(denied.id)).state, 'FAILED')
  assert.equal(await processOne(send), false)
  console.log(
    'ok - per-ticket resource allocation, fresh project data, isolation and denied sources',
  )
  const reviewed = { ...goal, id: randomUUID() }
  await submitGoal(reviewed)
  const withReview = { ...ticket, reviewer: 'claude' }
  await processOne(planner([withReview, ticket]))
  const reviewedTicket = await prisma.agentRun.findFirstOrThrow({
    where: { goalId: reviewed.id, goalIndex: 1 },
  })
  assert.deepEqual(reviewedTicket.plan, ['openai', 'claude', 'openai'])
  await processOne(send)
  const finalMarker = 'answer-marker-' + calls.length
  await processOne(send)
  assert.ok(calls.at(-1)!.prompt.includes(finalMarker))
  for (const invalid of [[withReview, withReview], [{ ...ticket, reviewer: 'grok' }]]) {
    const over = { ...goal, id: randomUUID() }
    await submitGoal(over)
    await processOne(planner(invalid))
    assert.equal((await runDetail(over.id)).state, 'FAILED')
    assert.equal(await processOne(send), false)
  }
  console.log('ok - optional review, revised result forwarding, provider and cost limits')
  const bad = { ...goal, id: randomUUID() }
  await submitGoal(bad)
  await processOne(planner([ticket, { ...ticket, provider: 'code' }]))
  assert.equal((await runDetail(bad.id)).state, 'FAILED')
  assert.equal(await prisma.agentRun.count({ where: { goalId: bad.id } }), 0)
  const cancel = { ...goal, id: randomUUID() }
  await submitGoal(cancel)
  await processOne(planner([ticket, ticket]))
  const first = await prisma.agentRun.findFirstOrThrow({
    where: { goalId: cancel.id, goalIndex: 1 },
  })
  await actOnRun(first.id, 'stop')
  assert.equal(await processOne(send), false)
  console.log('ok - automatic planning, routing, context, stop and provider restrictions')
  const retryGoal = { ...goal, id: randomUUID() }
  await submitGoal(retryGoal)
  await processOne(planner([ticket, ticket]))
  const stalled = await prisma.agentRun.findFirstOrThrow({
    where: { goalId: retryGoal.id, goalIndex: 1 },
  })
  await processOne(failure)
  assert.equal(await processOne(send), false)
  assert.equal(
    (await prisma.actionItem.findUniqueOrThrow({ where: { id: stalled.taskId! } })).status,
    'BLOCKED',
  )
  await actOnRun(stalled.id, 'retry')
  await processOne(send)
  await processOne(send)
  assert.deepEqual(
    (await overview({ projectId, take: 50 })).runs.find((r) => r.id === retryGoal.id)?.progress,
    { total: 2, ready: 2 },
  )
  console.log('ok - failed tickets block successors until retry')
  const { saveRoutine, targets } = await import('../src/ai/providers.js')
  const other = randomUUID()
  await prisma.project.create({ data: { id: other, name: 'Routine Test', key: other } })
  const credential = { trigger: 'trig_test123', token: 'routine-test-secret' }
  await assert.rejects(saveRoutine(projectId, credential))
  const list = await saveRoutine(other, credential)
  assert.equal(list.find((p) => p.id === other)?.trigger, credential.trigger)
  assert.ok(!JSON.stringify(list).includes(credential.token))
  assert.ok(!JSON.stringify(await prisma.appSetting.findMany()).includes(credential.token))
  assert.equal((await targets(other)).code.key, credential.token)
  assert.equal((await targets(projectId)).code.trigger, 'trig_abc')
  await saveRoutine(other, null)
  assert.equal((await targets(other)).code.key, undefined)
  console.log('ok - encrypted project routines, deployment priority and removal')
  for (const [stop_reason, expected] of [
    ['max_tokens', /Ausgabelimit/],
    ['refusal', /abgelehnt/],
    ['pause_turn', /pausiert/],
  ] as const) {
    const interrupted = { ...goal, id: randomUUID() }
    await submitGoal(interrupted)
    await processOne(async () =>
      Response.json({
        stop_reason,
        content: [{ type: 'text', text: 'partial-private-data' }],
        usage: { input_tokens: 84, output_tokens: 12 },
      }),
    )
    const trace = await runDetail(interrupted.id)
    assert.equal(trace.state, 'FAILED')
    assert.match(trace.error!, expected)
    assert.equal(trace.steps[0]!.inputTokens, 84)
    assert.equal(trace.steps[0]!.outputTokens, 12)
    assert.equal(trace.steps[0]!.response, null)
    assert.equal(trace.tickets.length, 0)
    assert.doesNotMatch(JSON.stringify(trace), /partial-private-data/)
  }
  console.log('ok - distinct stop reasons, failed usage and no partial tickets')
  const { outputBudget } = await import('../src/ai/providers.js')
  assert.equal(outputBudget('claude', 'claude-opus-5-6', 'short', false), 8192)
  assert.equal(outputBudget('claude', 'claude-opus-5-6', 'short', true), 16384)
  assert.equal(outputBudget('claude', 'claude-opus-5-6', 'x'.repeat(6000), false), 16384)
  assert.equal(outputBudget('grok', 'grok-4.7', 'short', false, 16384), 16384)
  assert.equal(outputBudget('code', 'Cloud-Routine', 'short', false), null)
  const budgeted = agentInput.parse({ ...input(), plan: ['openai', 'claude'] })
  await submitRun(budgeted)
  const budgets: number[] = []
  const cutOff: typeof fetch = async (_, opts) => {
    const limit = JSON.parse(String(opts?.body)).max_output_tokens
    budgets.push(limit)
    return Response.json({
      status: 'incomplete',
      incomplete_details: { reason: 'max_output_tokens' },
      usage: { output_tokens: limit },
    })
  }
  await processOne(cutOff)
  assert.equal(await processOne(send), false)
  await prisma.agentStep.updateMany({
    where: { runId: budgeted.id },
    data: { outputLimit: null, outputTokens: 4096 },
  })
  await actOnRun(budgeted.id, 'retry')
  await processOne(cutOff)
  await actOnRun(budgeted.id, 'retry')
  await processOne(async (url, opts) => {
    const body = JSON.parse(String(opts?.body))
    budgets.push(body.max_output_tokens ?? body.max_tokens)
    return send(url, opts)
  })
  assert.deepEqual(budgets, [16384, 16384, 32768, 8192])
  const finished = await runDetail(budgeted.id)
  assert.equal(finished.state, 'REVIEW')
  assert.deepEqual(
    finished.steps.map((s) => s.outputLimit),
    [null, 16384, 32768, 8192],
  )
  console.log('ok - adaptive response budgets, legacy retry, per-step isolation and no auto-resend')
  const blocked = input()
  await submitRun(blocked)
  await prisma.project.update({ where: { id: projectId }, data: { status: 'ARCHIVED' } })
  const previous = calls.length
  await processOne(send)
  assert.equal(calls.length, previous)
  assert.equal((await runDetail(blocked.id)).state, 'FAILED')
  console.log('ok - isolated routine handoff and project guard')
} finally {
  await prisma.$disconnect()
  connection.disconnect()
}
