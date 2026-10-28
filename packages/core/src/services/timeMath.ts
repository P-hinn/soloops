/**
 * The decisions behind the clock, without a database.
 *
 * time.ts asks these questions with rows in hand; kept apart so that they can
 * be tested without bringing Postgres up — the same split as automationMath.ts.
 */
import type { InvoiceStatus } from '@prisma/client'

/**
 * Below this a stopped timer is a slip, not work: a double click, a start on
 * the wrong project. Such a booking is dropped instead of kept as a
 * three-second line on the invoice.
 */
export const MIN_TIMER_SEC = 60

/** Whether a stop that ran for `durationSec` is kept at all. */
export function keepsStop(durationSec: number): boolean {
  return durationSec >= MIN_TIMER_SEC
}

type Target = { projectId: string; actionItemId: string | null; description: string }

/**
 * A start on what is already running is the same start again — a double
 * click, or two clients racing. It returns the running timer instead of
 * stopping it after a few seconds and opening a twin.
 *
 * A start with a different text on the same project is a new piece of work,
 * and does stop the running one. An empty text means "this project", not
 * "something new".
 */
export function isSameStart(running: Target, next: Target): boolean {
  return (
    running.projectId === next.projectId &&
    running.actionItemId === next.actionItemId &&
    (!next.description || next.description === running.description)
  )
}

export type TimeStatus = 'running' | 'not_billable' | 'open' | 'draft' | 'billed'

/** Where a booking stands, as the list of a period shows it. */
export function timeStatus(entry: {
  endedAt: Date | null
  billable: boolean
  invoiceStatus: InvoiceStatus | null
}): TimeStatus {
  if (!entry.endedAt) return 'running'
  if (entry.invoiceStatus === 'DRAFT') return 'draft'
  if (entry.invoiceStatus) return 'billed'
  return entry.billable ? 'open' : 'not_billable'
}
