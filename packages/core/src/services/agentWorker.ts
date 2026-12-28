import { expandGoal, planningRequest, ticketContext } from './agentGoals.js'
import type { AgentRun } from '@prisma/client'
import { agentProvider } from '@soloops/shared'
import { prisma } from '../db.js'
import { forgetSettings } from '../settings.js'
import { open, seal } from './secretbox.js'
import {
  buildRequest,
  callProvider,
  outputBudget,
  outputLimitError,
  ProviderError,
  targets,
} from '../ai/providers.js'

const expired = 'Worker unterbrochen. Vor einem neuen Versuch den Anbieter prüfen.'

// PostgreSQL is the outbox. The application never queues plaintext in Redis.
// A stale claim fails closed: the upstream server might have accepted it.
export async function recoverRuns() {
  const cutoff = new Date(Date.now() - 10 * 60_000)
  await prisma.$transaction(async (tx) => {
    await tx.actionItem.updateMany({
      where: {
        done: false,
        status: 'DOING',
        agentRuns: { some: { goalId: { not: null }, state: 'RUNNING', updatedAt: { lt: cutoff } } },
      },
      data: { status: 'BLOCKED' },
    })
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
      SELECT id FROM "AgentRun" r WHERE state = 'QUEUED'
      AND NOT EXISTS (
        SELECT 1 FROM "AgentRun" earlier WHERE earlier."goalId" = r."goalId"
        AND earlier."goalIndex" < r."goalIndex" AND earlier.state NOT IN ('REVIEW','ACCEPTED')
      )
      ORDER BY "updatedAt",id LIMIT 1 FOR UPDATE SKIP LOCKED`
    if (!row) return null
    return tx.agentRun.update({
      where: { id: row.id },
      data: { state: 'RUNNING' },
      include: {
        steps: {
          select: {
            position: true,
            responseBox: true,
            error: true,
            outputLimit: true,
            model: true,
            provider: true,
          },
          orderBy: { position: 'asc' },
        },
      },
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
  let usage: ProviderError['usage']
  try {
    const previous = run.steps.filter((s) => s.responseBox != null).map((s) => open(s.responseBox!))
    const brief = open(run.briefBox)
    for (let i = previous.length; i < run.plan.length; i++) {
      const provider = agentProvider.parse(run.plan[i])
      // Pick up key changes from the API process before each dispatch.
      forgetSettings()
      const target = (await targets(run.projectId))[provider]
      if (!target.key?.trim()) throw new ProviderError('Schlüssel oder Projektzuordnung fehlt.')
      const request =
        run.goalIndex === 0
          ? await planningRequest(run, brief)
          : buildRequest(run.title, await ticketContext(run, brief), previous, provider === 'code')
      const exhausted = Math.max(
        0,
        ...run.steps
          .filter(
            (s) =>
              s.position === i &&
              s.provider === provider &&
              s.model === target.model &&
              s.error === outputLimitError,
          )
          // Before outputLimit was recorded, every request was capped at 4096.
          .map((s) => s.outputLimit ?? 4096),
      )
      const outputLimit = outputBudget(
        provider,
        target.model,
        request,
        run.goalIndex === 0,
        exhausted,
      )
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
        if (run.goalId && run.taskId)
          await tx.actionItem.updateMany({
            where: {
              id: run.taskId,
              projectId: run.projectId,
              done: false,
              status: { in: ['TODO', 'BLOCKED'] },
            },
            data: { status: 'DOING' },
          })
        return tx.agentStep.create({
          data: {
            runId: run.id,
            position: i,
            attempt: run.attempt,
            provider,
            model: target.model,
            outputLimit,
            requestBox: seal(request),
          },
        })
      })
      if (!step) return true
      stepId = step.id
      const result = await callProvider(provider, target, request, send, outputLimit)
      usage = { input: result.input, output: result.output }
      const last = i === run.plan.length - 1
      const state =
        run.goalIndex === 0
          ? 'ACCEPTED'
          : provider === 'code'
            ? 'HANDOFF'
            : last
              ? 'REVIEW'
              : 'RUNNING'
      const changed = await prisma.$transaction(async (tx) => {
        const current = await tx.agentRun.updateMany({
          where: owned(run),
          data: { state, updatedAt: new Date() },
        })
        if (current.count && run.goalIndex === 0) await expandGoal(tx, run, result.text)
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
      usage = undefined
      previous.push(result.text)
    }
  } catch (e) {
    if (e instanceof ProviderError && e.usage) usage = e.usage
    const error =
      e instanceof ProviderError
        ? e.message
        : 'Keine bestätigte Antwort. Bitte vor einem neuen Versuch beim Anbieter prüfen.'
    await prisma.$transaction(async (tx) => {
      const failed = await tx.agentRun.updateMany({
        where: owned(run),
        data: { state: 'FAILED', error },
      })
      if (failed.count && run.goalId && run.taskId)
        await tx.actionItem.updateMany({
          where: { id: run.taskId, done: false, projectId: run.projectId },
          data: { status: 'BLOCKED' },
        })
      if (stepId)
        await tx.agentStep.updateMany({
          where: { id: stepId, endedAt: null },
          data: {
            error,
            endedAt: new Date(),
            inputTokens: usage?.input,
            outputTokens: usage?.output,
          },
        })
    })
  }
  return true
}
