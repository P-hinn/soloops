import { prisma } from '../db.js'
import { env } from '../env.js'
import { createInvoice } from './invoices.js'

export const billingDay = (now: Date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: env.TZ }).format(now)

// Preserve the original day even after February shortened one occurrence.
export function nextBillingDay(on: string, months: number, anchor: number) {
  const date = new Date(on)
  date.setUTCMonth(date.getUTCMonth() + months + 1, 0)
  date.setUTCDate(Math.min(anchor, date.getUTCDate()))
  return date.toISOString().slice(0, 10)
}

export async function runInvoicePlans(now = new Date()) {
  const plans = await prisma.invoicePlan.findMany({
    where: { active: true, nextOn: { lte: billingDay(now) }, client: { archived: false } },
    orderBy: { nextOn: 'asc' },
  })
  let created = 0
  const failures: string[] = []
  for (const plan of plans) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const claim = await tx.invoicePlan.updateMany({
          where: { id: plan.id, active: true, nextOn: plan.nextOn },
          data: { nextOn: nextBillingDay(plan.nextOn, plan.months, plan.anchorDay) },
        })
        if (!claim.count) return false
        await createInvoice(
          {
            clientId: plan.clientId,
            issueDate: now,
            intro: 'Serientermin ' + plan.nextOn.split('-').reverse().join('.'),
            items: [
              {
                description: plan.description,
                unit: 'Pauschale',
                quantity: 1,
                unitPriceCents: plan.amountCents,
              },
            ],
          },
          tx,
        )
        return true
      })
      if (result) created++
    } catch (error) {
      console.error('[invoice-plan]', plan.id, error)
      failures.push(plan.id)
    }
  }
  if (failures.length) throw new Error('Fehlgeschlagene Serien: ' + failures.join(', '))
  return { created }
}
