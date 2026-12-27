import type { AgentRun } from '@prisma/client'
import { agentProvider } from '@soloops/shared'
import { prisma } from '../db.js'
import { forgetSettings } from '../settings.js'
import { open, seal } from './secretbox.js'
import { buildRequest, callProvider, ProviderError, targets } from '../ai/providers.js'

const expired = 'Worker unterbrochen. Vor einem neuen Versuch den Anbieter prüfen.'

// PostgreSQL is the outbox. The application never queues plaintext in Redis.
// A stale claim fails closed: the upstream server might have accepted it.
export async function recoverRuns() {
  const cutoff = new Date(Date.now() - 10 * 60_000)
  await prisma.$transaction(async (tx) => {
    await tx.agentRun.updateMany({
      where: { state: 'RUNNING', updatedAt: { lt: cutoff } },
      data: { state: 'FAILED', error: expired },
    })
    await tx.agentStep.updateMany({
      where: { endedAt: null, startedAt: { lt: cutoff } },
      data: { error: expired, endedAt: new Date() },
    })
  })
}

async function claim() {
  return prisma.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "AgentRun" WHERE state = 'QUEUED'
      ORDER BY "updatedAt",id LIMIT 1 FOR UPDATE SKIP LOCKED`
    if (!row) return null
    return tx.agentRun.update({
      where: { id: row.id },
      data: { state: 'RUNNING' },
      include: { steps: { where: { responseBox: { not: null } }, orderBy: { position: 'asc' } } },
    })
  })
}

function owned(run: AgentRun) {
  return { id: run.id, state: 'RUNNING' as const, attempt: run.attempt }
}

export async function processOne(send = fetch) {
  const run = await claim()
  if (!run) return false
  let stepId: string | undefined
  try {
    const previous = run.steps.map((s) => open(s.responseBox!))
    const brief = open(run.briefBox)
    for (let i = previous.length; i < run.plan.length; i++) {
      const provider = agentProvider.parse(run.plan[i])
      // Pick up key changes from the API process before each dispatch.
      forgetSettings()
      const target = (await targets(run.projectId))[provider]
      if (!target.key?.trim()) throw new ProviderError('Schlüssel oder Projektzuordnung fehlt.')
      const request = buildRequest(run.title, brief, previous, provider === 'code')
      const step = await prisma.$transaction(async (tx) => {
        // Compare and set before every paid call, including after a review.
        const current = await tx.agentRun.updateMany({
          where: owned(run),
          data: { updatedAt: new Date() },
        })
        if (!current.count) return null
        if (
          run.projectId &&
          !(await tx.project.count({ where: { id: run.projectId, status: { not: 'ARCHIVED' } } }))
        )
          throw new ProviderError('Projekt archiviert.')
        if (
          run.taskId &&
          !(await tx.actionItem.count({
            where: { id: run.taskId, done: false, projectId: run.projectId },
          }))
        )
          throw new ProviderError('Ticket wurde geschlossen oder verschoben.')
        return tx.agentStep.create({
          data: {
            runId: run.id,
            position: i,
            attempt: run.attempt,
            provider,
            model: target.model,
            requestBox: seal(request),
          },
        })
      })
      if (!step) return true
      stepId = step.id
      const result = await callProvider(provider, target, request, send)
      const last = i === run.plan.length - 1
      const state = provider === 'code' ? 'HANDOFF' : last ? 'REVIEW' : 'RUNNING'
      const changed = await prisma.$transaction(async (tx) => {
        const current = await tx.agentRun.updateMany({
          where: owned(run),
          data: { state, updatedAt: new Date() },
        })
        // A stop cannot unsend a request; preserve the receipt, never advance.
        await tx.agentStep.updateMany({
          where: { id: step.id, endedAt: null },
          data: {
            endedAt: new Date(),
            responseBox: seal(result.text),
            inputTokens: result.input,
            outputTokens: result.output,
          },
        })
        return current.count
      })
      if (!changed) return true
      stepId = undefined
      previous.push(result.text)
    }
  } catch (e) {
    const error =
      e instanceof ProviderError
        ? e.message
        : 'Keine bestätigte Antwort. Bitte vor einem neuen Versuch beim Anbieter prüfen.'
    await prisma.$transaction(async (tx) => {
      await tx.agentRun.updateMany({ where: owned(run), data: { state: 'FAILED', error } })
      if (stepId)
        await tx.agentStep.updateMany({
          where: { id: stepId, endedAt: null },
          data: { error, endedAt: new Date() },
        })
    })
  }
  return true
}
