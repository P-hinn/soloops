/** Requires an empty, migrated, disposable PostgreSQL test DB and Redis. No network calls to providers. */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { agentInput } from '@soloops/shared'

const database = new URL(process.env.DATABASE_URL ?? '')
assert.match(database.pathname, /test$/, 'Use a disposable database ending in test')
const projectId = randomUUID()
Object.assign(process.env, {
  ANTHROPIC_API_KEY: 'fake-anthropic',
  OPENAI_API_KEY: 'fake-openai',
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
    ['api.anthropic.com', 'api.openai.com', 'api.grok.com'],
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
