import type { AgentRun, Prisma } from '@prisma/client'
import { agentProvider, providerNames, type AgentInput, type AgentAction } from '@soloops/shared'
import { prisma } from '../db.js'
import { targets, codeRoutes, providerEndpoints } from '../ai/providers.js'
import { invalid, conflict } from '../rules.js'
import { seal, open, openOrNull } from './secretbox.js'
import { createTask, updateTask } from './taskWrite.js'

async function validateDispatch(plan: string[], projectId?: string | null) {
  const config = await targets(projectId)
  for (const entry of plan) {
    const provider = agentProvider.parse(entry)
    if (!config[provider].key?.trim())
      throw invalid(providerNames[provider] + ' ist noch nicht eingerichtet.')
  }
}

export async function submitRun(input: AgentInput) {
  // The client reuses this UUID for transport retries. Never restart on replay.
  const existing = await prisma.agentRun.findUnique({ where: { id: input.id } })
  if (existing) return { id: existing.id }
  const projectId = input.projectId ?? null
  if (projectId)
    await prisma.project.findFirstOrThrow({ where: { id: projectId, status: { not: 'ARCHIVED' } } })
  if (input.taskId)
    await prisma.actionItem.findFirstOrThrow({
      where: { id: input.taskId, projectId, done: false },
    })
  if (input.start) await validateDispatch(input.plan, projectId)
  const data = {
    id: input.id,
    projectId,
    title: input.title,
    briefBox: seal(input.brief),
    plan: input.plan,
    state: input.start ? ('QUEUED' as const) : ('DRAFT' as const),
  }
  if (input.ticket && !input.taskId) {
    // One nested insert for the board card and its durable job.
    await createTask({ title: input.title, projectId, source: 'AI' }, undefined, data)
  } else {
    await prisma.agentRun.create({ data: { ...data, taskId: input.taskId } })
  }
  return { id: input.id }
}

const summary = {
  resources: true,
  goalId: true,
  goalIndex: true,
  goal: { select: { title: true } },
  id: true,
  projectId: true,
  taskId: true,
  title: true,
  plan: true,
  state: true,
  attempt: true,
  error: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AgentRunSelect

export async function overview(filter: {
  projectId?: string
  state?: AgentRun['state']
  q?: string
  take: number
  taskId?: string
}) {
  const scope = { projectId: filter.projectId, taskId: filter.taskId }
  const where: Prisma.AgentRunWhereInput = {
    ...scope,
    state: filter.state,
    OR: filter.q
      ? [
          { title: { contains: filter.q, mode: 'insensitive' } },
          { goal: { title: { contains: filter.q, mode: 'insensitive' } } },
        ]
      : undefined,
  }
  const [runs, counts, projects, stats, keys, db, repos, workflows, active] = await Promise.all([
    prisma.agentRun.findMany({
      where,
      select: {
        ...summary,
        tickets: { select: { state: true } },
        steps: {
          select: {
            model: true,
            provider: true,
            startedAt: true,
            endedAt: true,
            position: true,
            attempt: true,
            inputTokens: true,
            outputTokens: true,
            error: true,
          },
          orderBy: [{ attempt: 'desc' }, { position: 'desc' }],
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: filter.take + 1,
    }),
    prisma.agentRun.groupBy({ by: ['state'], where: scope, _count: true }),
    prisma.project.findMany({
      select: { id: true, key: true, name: true, status: true },
      orderBy: { name: 'asc' },
    }),
    prisma.agentStep.groupBy({
      by: ['provider'],
      where: { run: scope },
      _count: true,
      _sum: { inputTokens: true, outputTokens: true },
    }),
    targets(filter.projectId),
    prisma.$queryRaw<{ bytes: bigint; jobs: bigint; steps: bigint }[]>`
     SELECT pg_database_size(current_database()) AS bytes,
       pg_total_relation_size('"AgentRun"') AS jobs,
       pg_total_relation_size('"AgentStep"') AS steps`,
    prisma.pipelineRepo.findMany({
      where: { enabled: true, projectId: filter.projectId },
      select: { slug: true, branch: true, provider: true, projectId: true },
      orderBy: { slug: 'asc' },
    }),
    prisma.automationFlow.findMany({
      where: { active: true, missingSince: null, projectId: filter.projectId },
      select: { id: true, name: true, projectId: true, failStreak: true },
      orderBy: { name: 'asc' },
    }),
    prisma.agentStep.findMany({ where: { run: scope, endedAt: null }, select: { provider: true } }),
  ])
  // A repository hand-off answers with the address of its external session.
  // That address is where the work ends up, so the list carries it. Text
  // results stay sealed until one run is opened.
  const handoffs = await prisma.agentStep.findMany({
    where: {
      runId: { in: runs.map((r) => r.id) },
      provider: 'code',
      error: null,
      responseBox: { not: null },
    },
    select: { runId: true, responseBox: true },
    orderBy: { attempt: 'asc' },
  })
  // A box that cannot be opened — a changed secret, a restored database —
  // costs this one link. It must not take the whole list down with it.
  const links = new Map<string, string>()
  for (const step of handoffs) {
    const url = openOrNull(step.responseBox)
    if (url && /^https:\/\/claude\.ai\/code\/[a-zA-Z0-9_-]+$/.test(url)) links.set(step.runId, url)
  }
  const routes = await codeRoutes()
  const providers = agentProvider.options.map((key) => {
    const row = stats.find((s) => s.provider === key)
    return {
      key,
      model: keys[key].model,
      endpoint: providerEndpoints[key],
      active: active.filter((s) => s.provider === key).length,
      configured:
        key === 'code' && !filter.projectId
          ? Object.keys(routes).length > 0
          : !!keys[key].key?.trim(),
      calls: row?._count ?? 0,
      usageReported: row?._sum.inputTokens != null || row?._sum.outputTokens != null,
      tokens: (row?._sum.inputTokens ?? 0) + (row?._sum.outputTokens ?? 0),
    }
  })
  return {
    projects: projects.map((p) => ({ ...p, code: !!routes[p.id]?.trigger })),
    providers,
    counts: Object.fromEntries(counts.map((row) => [row.state, row._count])),
    runs: runs.slice(0, filter.take).map(({ steps, tickets, ...r }) => ({
      ...r,
      latest: steps[0],
      link: links.get(r.id) ?? null,
      trace: steps.slice().reverse(),
      progress: tickets.length
        ? {
            total: tickets.length,
            ready: tickets.filter((t) => ['ACCEPTED', 'REVIEW', 'HANDOFF'].includes(t.state))
              .length,
          }
        : undefined,
    })),
    more: runs.length > filter.take,
    infra: {
      databaseBytes: Number(db[0]?.bytes ?? 0),
      runBytes: Number(db[0]?.jobs ?? 0),
      stepBytes: Number(db[0]?.steps ?? 0),
      repos,
      workflows,
    },
  }
}

export async function runDetail(id: string) {
  const { briefBox, steps, tickets, ...run } = await prisma.agentRun.findUniqueOrThrow({
    where: { id },
    select: {
      ...summary,
      briefBox: true,
      tickets: {
        orderBy: { goalIndex: 'asc' },
        select: { id: true, title: true, plan: true, briefBox: true, state: true },
      },
      steps: { orderBy: [{ attempt: 'asc' }, { position: 'asc' }] },
    },
  })
  return {
    ...run,
    brief: open(briefBox),
    tickets: tickets.map(({ briefBox, ...ticket }) => ({ ...ticket, brief: open(briefBox) })),
    steps: steps.map(({ requestBox, responseBox, ...step }) => ({
      ...step,
      request: open(requestBox),
      response: responseBox ? open(responseBox) : null,
    })),
  }
}

export async function actOnRun(id: string, action: AgentAction, closeTask = false) {
  const run = await prisma.agentRun.findUniqueOrThrow({ where: { id } })
  const where = { id, state: run.state, attempt: run.attempt }
  const stale = () => conflict('Zustand geändert. Auftrag bitte aktualisieren.')
  let state: AgentRun['state']
  if (action === 'start' && run.state === 'DRAFT') state = 'QUEUED'
  else if (action === 'retry' && run.state === 'FAILED' && run.attempt < 3) state = 'QUEUED'
  else if (
    action === 'stop' &&
    ['DRAFT', 'QUEUED', 'RUNNING', 'REVIEW', 'FAILED'].includes(run.state)
  )
    state = 'STOPPED'
  else if (action === 'accept' && ['REVIEW', 'HANDOFF'].includes(run.state)) state = 'ACCEPTED'
  else throw stale()
  if (state === 'QUEUED') await validateDispatch(run.plan, run.projectId)
  if (state === 'ACCEPTED' && closeTask && run.taskId) {
    const task = await prisma.actionItem.findUniqueOrThrow({ where: { id: run.taskId } })
    if (task.projectId !== run.projectId)
      throw conflict('Ticket gehört jetzt zu einem anderen Projekt.')
  }
  if (state === 'STOPPED' && run.goalId) {
    await prisma.$transaction(async (tx) => {
      const changed = await tx.agentRun.updateMany({ where, data: { state: 'STOPPED' } })
      if (!changed.count) throw stale()
      await tx.actionItem.updateMany({
        where: {
          projectId: run.projectId,
          done: false,
          status: { in: ['DOING', 'BLOCKED'] },
          agentRuns: {
            some: {
              goalId: run.goalId,
              goalIndex: { gte: run.goalIndex! },
              state: { in: ['STOPPED', 'RUNNING', 'FAILED'] },
            },
          },
        },
        data: { status: 'TODO' },
      })
      await tx.agentRun.updateMany({
        where: {
          goalId: run.goalId,
          goalIndex: { gt: run.goalIndex! },
          state: { in: ['QUEUED', 'RUNNING', 'FAILED'] },
        },
        data: { state: 'STOPPED' },
      })
    })
    return { id }
  }
  const changed = await prisma.agentRun.updateMany({
    where,
    data: {
      state,
      attempt: action === 'retry' ? { increment: 1 } : undefined,
      error: state === 'QUEUED' ? null : undefined,
    },
  })
  if (!changed.count) throw stale()
  if (state === 'ACCEPTED' && closeTask && run.taskId) {
    try {
      await updateTask(run.taskId, { done: true })
    } catch {
      throw conflict('Ergebnis abgenommen. Ticket bitte im Board prüfen.')
    }
  }
  return { id }
}
