import {
  listTextModels,
  textProvider,
  routineInput,
  routineProjects,
  saveRoutine,
} from '@soloops/core/ai/providers.js'
import { projectContext, submitGoal } from '@soloops/core/services/agentGoals.js'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { AgentState, goalInput, idParam, agentAction, agentInput } from '@soloops/shared'
import { connection } from '@soloops/core/queue.js'
import { actOnRun, overview, runDetail, submitRun } from '@soloops/core/services/agentRuns.js'

const routes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate)
  app.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (req.principal?.type !== 'user')
      return reply.code(403).send({ error: 'Nur für den angemeldeten Besitzer.' })
  })
  app.get(
    '/',
    {
      schema: {
        querystring: z.object({
          projectId: z.string().optional(),
          taskId: z.string().optional(),
          q: z.string().trim().max(160).optional(),
          state: AgentState.optional(),
          take: z.coerce.number().int().min(1).max(500).default(50),
        }),
      },
    },
    async (req) => {
      const info = await overview(req.query)
      const redis = connection.status === 'ready'
      const worker =
        redis &&
        !!(await Promise.race([
          connection.get('soloops:agent-worker').catch(() => null),
          new Promise((resolve) => setTimeout(() => resolve(null), 500)),
        ]))
      return { ...info, infra: { ...info.infra, redis, worker } }
    },
  )
  app.get(
    '/models/:provider',
    { schema: { params: z.object({ provider: textProvider }) } },
    async (req) => listTextModels(req.params.provider),
  )
  app.get('/routines', async () => routineProjects())
  app.put(
    '/routines/:id',
    { schema: { params: idParam, body: z.object({ routine: routineInput.nullable() }).strict() } },
    async (req) => saveRoutine(req.params.id, req.body.routine),
  )
  app.get('/context/:id', { schema: { params: idParam } }, async (req) =>
    projectContext(req.params.id),
  )
  app.post('/goals', { schema: { body: goalInput } }, async (req) => submitGoal(req.body))
  app.get('/:id', { schema: { params: idParam } }, async (req) => runDetail(req.params.id))
  app.post('/', { schema: { body: agentInput } }, async (req) => submitRun(req.body))
  app.post(
    '/:id/action',
    {
      schema: {
        params: idParam,
        body: z
          .object({
            action: agentAction,
            closeTask: z.boolean().default(false),
          })
          .strict(),
      },
    },
    async (req) => actOnRun(req.params.id, req.body.action, req.body.closeTask),
  )
}
export default routes
