/**
 * The clock.
 *
 * What makes time tracking more than two timestamps is three rules, and all
 * three live here rather than in the route, because two other surfaces book
 * time as well — the automation connector and the MCP server — and a booking
 * made there has to be worth the same money as one made by hand:
 *
 *  - **One running timer.** Starting a second one stops the first instead of
 *    double-tracking. Starting the same one again is the same timer, and a
 *    stop under a minute is dropped (see timeMath.ts).
 *  - **A booking carries its rate.** Resolved when it is made, not when it is
 *    invoiced, so a later rate change cannot rewrite history.
 *  - **A booking that is invoiced is settled.** It may not be deleted, and
 *    once the invoice has left the draft it may not be changed either.
 */
import type { Prisma, TimeSource } from '@prisma/client'
import { prisma } from '../db.js'
import { env } from '../env.js'
import { invoiceDefaults } from '../settings.js'
import { conflict, invalid, notFound } from '../rules.js'
import { periodBounds } from './tz.js'
import { isSameStart, keepsStop, timeStatus } from './timeMath.js'

type Db = Prisma.TransactionClient

/**
 * Serialises starts. Two of them interleaving read "nothing is running" at
 * the same moment and opened two timers; the lock makes the second one wait
 * and then see the first.
 */
const TIMER_LOCK = 4_711_001

/** What the interface shows with a booking, everywhere it shows one. */
const withLabels = {
  project: { select: { id: true, key: true, name: true, color: true } },
  actionItem: { select: { id: true, title: true } },
} as const

/** Hourly rate: project > client > global default. */
export async function resolveRateCents(projectId: string): Promise<number> {
  const project = await prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    include: { client: true },
  })
  if (project.hourlyRateCents ?? project.client?.hourlyRateCents) {
    return (project.hourlyRateCents ?? project.client?.hourlyRateCents)!
  }
  return (await invoiceDefaults()).hourlyRateCents
}

export type StartTimer = {
  projectId?: string | null
  actionItemId?: string | null
  description?: string
  billable: boolean
  tags: string[]
  source: TimeSource
}

/**
 * Start the clock.
 *
 * On a task the project comes from the task, so a ticket and its booking can
 * never end up on different projects.
 */
export async function startTimer(input: StartTimer) {
  const task = input.actionItemId
    ? await prisma.actionItem.findUniqueOrThrow({ where: { id: input.actionItemId } })
    : null
  const projectId = input.projectId ?? task?.projectId
  if (!projectId) {
    throw invalid('Die Aufgabe hängt an keinem Projekt — Zeiterfassung braucht eines (Stundensatz)')
  }

  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } })
  const rateCents = await resolveRateCents(projectId)
  // Without a description of its own the task title is the better label
  // than an empty line in the report.
  const description = input.description || task?.title || ''
  const actionItemId = input.actionItemId ?? null

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TIMER_LOCK})`

    const running = await tx.timeEntry.findFirst({
      where: { endedAt: null },
      include: withLabels,
    })
    if (running && isSameStart(running, { projectId, actionItemId, description })) {
      return running
    }
    // Stop a running timer automatically — no double tracking.
    if (running) await stopEntry(running.id, {}, tx)

    return tx.timeEntry.create({
      data: {
        projectId,
        clientId: project.clientId,
        actionItemId,
        description,
        billable: input.billable,
        tags: input.tags,
        source: input.source,
        startedAt: new Date(),
        rateCents,
      },
      include: withLabels,
    })
  })
}

export type StopOptions = {
  /** What was done — the moment of stopping is the moment to say it. */
  description?: string
}

/**
 * Stop one booking, by id or whichever is running.
 *
 * Idempotent: stopping something that has already stopped gives back what is
 * there. Two clients racing on the same stop button must not produce two
 * different durations.
 *
 * Under a minute the booking is deleted rather than stopped, and the answer
 * says `discarded`. Without a description, and none coming with the stop,
 * the answer says `needsDescription` — the caller is the one to ask.
 */
export async function stopEntry(id: string, options: StopOptions = {}, db: Db = prisma) {
  const entry = await db.timeEntry.findUniqueOrThrow({ where: { id }, include: withLabels })
  if (entry.endedAt) return { ...entry, discarded: false, needsDescription: false }
  const endedAt = new Date()
  const durationSec = seconds(entry.startedAt, endedAt)

  if (!keepsStop(durationSec)) {
    await db.timeEntry.delete({ where: { id } })
    return { ...entry, endedAt, durationSec, discarded: true, needsDescription: false }
  }

  const stopped = await db.timeEntry.update({
    where: { id },
    data: {
      endedAt,
      durationSec,
      ...(options.description?.trim() ? { description: options.description.trim() } : {}),
    },
    include: withLabels,
  })
  return { ...stopped, discarded: false, needsDescription: !stopped.description.trim() }
}

export async function stopTimer(id?: string, options: StopOptions = {}) {
  const running = id
    ? await prisma.timeEntry.findUnique({ where: { id } })
    : await prisma.timeEntry.findFirst({ where: { endedAt: null } })
  if (!running) throw notFound('Kein laufender Timer')
  return stopEntry(running.id, options)
}

export type LogTime = {
  projectId: string
  actionItemId?: string | null
  description: string
  startedAt: string | Date
  endedAt: string | Date
  billable: boolean
  tags: string[]
  rateCents?: number | null
  source?: TimeSource
}

/** A booking written down after the fact. */
export async function logTime(input: LogTime) {
  const startedAt = new Date(input.startedAt)
  const endedAt = new Date(input.endedAt)
  if (endedAt <= startedAt) throw invalid('Ende muss nach dem Start liegen')

  const project = await prisma.project.findUniqueOrThrow({ where: { id: input.projectId } })
  return prisma.timeEntry.create({
    data: {
      projectId: input.projectId,
      clientId: project.clientId,
      actionItemId: input.actionItemId ?? null,
      description: input.description,
      startedAt,
      endedAt,
      durationSec: seconds(startedAt, endedAt),
      billable: input.billable,
      tags: input.tags,
      source: input.source ?? 'MANUAL',
      rateCents: input.rateCents ?? (await resolveRateCents(input.projectId)),
    },
  })
}

export type UpdateTime = Partial<Omit<LogTime, 'projectId'>> & { projectId?: string }

export async function updateTime(id: string, input: UpdateTime) {
  const current = await prisma.timeEntry.findUniqueOrThrow({
    where: { id },
    include: { invoiceItem: { select: { invoice: { select: { status: true } } } } },
  })
  // On a draft the booking may still be corrected; on an invoice that went
  // out it is part of a document the client has.
  const invoiceStatus = current.invoiceItem?.invoice.status
  if (invoiceStatus && invoiceStatus !== 'DRAFT') {
    throw conflict('Eintrag steht auf einer gestellten Rechnung')
  }
  const startedAt = input.startedAt ? new Date(input.startedAt) : current.startedAt
  const endedAt = input.endedAt ? new Date(input.endedAt) : current.endedAt
  return prisma.timeEntry.update({
    where: { id },
    data: {
      description: input.description,
      billable: input.billable,
      tags: input.tags,
      rateCents: input.rateCents,
      projectId: input.projectId,
      actionItemId: input.actionItemId,
      startedAt,
      endedAt,
      durationSec: endedAt ? seconds(startedAt, endedAt) : 0,
    },
  })
}

/** Seconds between two moments, rounded — the one place that does it. */
export function seconds(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 1000)
}

export async function deleteTime(id: string) {
  const entry = await prisma.timeEntry.findUniqueOrThrow({ where: { id } })
  // The hours were worked and are on an invoice. Deleting the booking would
  // take the line item's basis away.
  if (entry.invoiceItemId) throw conflict('Eintrag ist bereits abgerechnet')
  await prisma.timeEntry.delete({ where: { id } })
}

export type TimeFilter = {
  projectId?: string
  clientId?: string
  actionItemId?: string
  from?: string
  to?: string
  billable?: boolean
  unbilledOnly?: boolean
  take?: number
}

/** The filter behind the list — shared with the unbilled view. */
export function timeWhere(q: TimeFilter) {
  return {
    ...(q.projectId ? { projectId: q.projectId } : {}),
    ...(q.clientId ? { clientId: q.clientId } : {}),
    ...(q.actionItemId ? { actionItemId: q.actionItemId } : {}),
    ...(q.billable !== undefined ? { billable: q.billable } : {}),
    ...(q.unbilledOnly ? { invoiceItemId: null, billable: true, endedAt: { not: null } } : {}),
    ...(q.from || q.to ? { startedAt: startedWithin(q.from, q.to) } : {}),
  }
}

/** Calendar days in the configured zone, `to` inclusive — see periodBounds. */
function startedWithin(from?: string, to?: string) {
  const { gte, lt } = periodBounds(from ?? '1970-01-01', to ?? '9999-12-31', env.TZ)
  return { ...(from ? { gte } : {}), ...(to ? { lt } : {}) }
}

export async function listTime(q: TimeFilter) {
  const entries = await prisma.timeEntry.findMany({
    where: timeWhere(q),
    orderBy: { startedAt: 'desc' },
    take: q.take ?? 200,
    include: {
      ...withLabels,
      client: { select: { id: true, name: true } },
      // What the window says was done. Subject and link only — the body is
      // for the repository, not for a list of bookings.
      commits: {
        select: { sha: true, subject: true, url: true, committedAt: true },
        orderBy: { committedAt: 'asc' },
      },
      invoiceItem: {
        select: { invoice: { select: { id: true, number: true, status: true } } },
      },
    },
  })
  return entries.map(({ invoiceItem, ...entry }) => ({
    ...entry,
    invoice: invoiceItem?.invoice ?? null,
    status: timeStatus({ ...entry, invoiceStatus: invoiceItem?.invoice.status ?? null }),
  }))
}

/** Weekly/monthly report, grouped by project. */
export async function timeReport(from: string, to: string, billableOnly = false) {
  const defaults = await invoiceDefaults()
  const where = {
    startedAt: startedWithin(from, to),
    endedAt: { not: null },
    ...(billableOnly ? { billable: true } : {}),
  }
  const grouped = await prisma.timeEntry.groupBy({
    by: ['projectId', 'rateCents'],
    where,
    _sum: { durationSec: true },
    _count: true,
  })
  // The list is paginated. Totals must include older bookings too.
  const unbilled = await prisma.timeEntry.aggregate({
    where: { ...where, billable: true, invoiceItemId: null },
    _sum: { durationSec: true },
  })
  const totals = new Map<string, { entries: number; seconds: number; centSeconds: number }>()
  for (const group of grouped) {
    const total = totals.get(group.projectId) ?? { entries: 0, seconds: 0, centSeconds: 0 }
    const seconds = group._sum.durationSec ?? 0
    total.seconds += seconds
    total.entries += group._count
    total.centSeconds += seconds * (group.rateCents ?? defaults.hourlyRateCents)
    totals.set(group.projectId, total)
  }
  const projects = await prisma.project.findMany({
    where: { id: { in: [...totals.keys()] } },
    include: { client: { select: { name: true } } },
  })
  const rows = projects.map((project) => {
    const { entries, seconds, centSeconds } = totals.get(project.id)!
    return {
      projectId: project.id,
      projectKey: project.key,
      projectName: project.name,
      clientName: project.client?.name ?? null,
      entries,
      seconds,
      hours: Math.round((seconds / 3600) * 100) / 100,
      valueCents: Math.round(centSeconds / 3600),
    }
  })

  return {
    from,
    to,
    unbilledSeconds: unbilled._sum.durationSec ?? 0,
    entryCount: rows.reduce((s, r) => s + r.entries, 0),
    totalSeconds: rows.reduce((s, r) => s + r.seconds, 0),
    totalValueCents: rows.reduce((s, r) => s + r.valueCents, 0),
    rows: rows.sort((a, b) => b.seconds - a.seconds),
  }
}

/** The running timer. There is never more than one. */
export function runningEntry() {
  return prisma.timeEntry.findFirst({
    where: { endedAt: null },
    include: withLabels,
    orderBy: { startedAt: 'desc' },
  })
}
