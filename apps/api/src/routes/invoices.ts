import { z } from 'zod'
import { prisma } from '@soloops/core/db.js'
import { billingDay } from '@soloops/core/services/invoicePlans.js'
import { invalid } from '@soloops/core/rules.js'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import {
  idParam,
  invoiceFromTimeInput,
  invoiceInput,
  invoiceStatusInput,
  invoicesQuery,
} from '@soloops/shared'
import { env } from '@soloops/core/env.js'
import { renderInvoicePdf } from '@soloops/core/services/invoicePdf.js'
import {
  createInvoice,
  deleteInvoice,
  getInvoice,
  invoiceForPdf,
  invoiceFromTime,
  listInvoices,
  setInvoiceStatus,
  updateInvoice,
} from '@soloops/core/services/invoices.js'

const routes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate)

  app.get('/', { schema: { querystring: invoicesQuery } }, async (req) => listInvoices(req.query))

  const planBody = z.object({
    clientId: z.string().min(1),
    description: z.string().trim().min(1).max(500),
    amountCents: z.number().int().positive().max(1000000000),
    months: z.union([z.literal(1), z.literal(3), z.literal(12)]),
    nextOn: z.string().date(),
  })
  app.get('/plans', async () =>
    prisma.invoicePlan.findMany({
      orderBy: { nextOn: 'asc' },
      include: { client: { select: { name: true, currency: true } } },
    }),
  )
  app.post('/plans', { schema: { body: planBody } }, async (req, reply) => {
    const data = req.body
    if (data.nextOn < billingDay(new Date()))
      throw invalid('Bitte heute oder einen späteren Start wählen.')
    const plan = await prisma.invoicePlan.create({
      data: { ...data, anchorDay: Number(data.nextOn.slice(-2)) },
    })
    return reply.code(201).send(plan)
  })
  app.patch(
    '/plans/:id',
    { schema: { params: idParam, body: z.object({ active: z.boolean() }) } },
    async (req) => prisma.invoicePlan.update({ where: { id: req.params.id }, data: req.body }),
  )
  app.delete('/plans/:id', { schema: { params: idParam } }, async (req, reply) => {
    await prisma.invoicePlan.delete({ where: { id: req.params.id } })
    return reply.code(204).send()
  })

  app.get('/:id', { schema: { params: idParam } }, async (req) => {
    const { id } = req.params
    return getInvoice(id)
  })

  app.post('/', { schema: { body: invoiceInput } }, async (req, reply) => {
    const data = req.body
    return reply.code(201).send(await createInvoice(data))
  })

  /**
   * Draft an invoice out of the booked hours of a period. Every entry in the
   * period becomes a line item and is then linked firmly, so that none of it
   * can end up on a second invoice.
   */
  app.post('/from-time', { schema: { body: invoiceFromTimeInput } }, async (req, reply) => {
    const data = req.body
    return reply.code(201).send(await invoiceFromTime(data, env.TZ))
  })

  app.patch('/:id', { schema: { params: idParam, body: invoiceInput.partial() } }, async (req) =>
    updateInvoice(req.params.id, req.body),
  )

  app.post('/:id/status', { schema: { params: idParam, body: invoiceStatusInput } }, async (req) =>
    setInvoiceStatus(req.params.id, req.body.status),
  )

  app.get('/:id/pdf', { schema: { params: idParam } }, async (req, reply) => {
    const { id } = req.params
    const invoice = await invoiceForPdf(id)
    const pdf = await renderInvoicePdf(invoice)
    reply.header('Content-Type', 'application/pdf')
    reply.header('Content-Disposition', `inline; filename="${invoice.number}.pdf"`)
    return reply.send(pdf)
  })

  app.delete('/:id', { schema: { params: idParam } }, async (req, reply) => {
    const { id } = req.params
    await deleteInvoice(id)
    return reply.code(204).send()
  })
}

export default routes
