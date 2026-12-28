import { z } from 'zod'

export const providerNames = {
  claude: 'Claude',
  openai: 'ChatGPT (OpenAI)',
  grok: 'Grok',
  code: 'Claude Code',
} as const
export const agentProvider = z.enum(['claude', 'openai', 'grok', 'code'])
export type AgentProvider = z.infer<typeof agentProvider>
export const AgentState = z.enum([
  'DRAFT',
  'QUEUED',
  'RUNNING',
  'REVIEW',
  'HANDOFF',
  'ACCEPTED',
  'STOPPED',
  'FAILED',
])
export type RunState = z.infer<typeof AgentState>
export const agentLabels = {
  DRAFT: 'Entwurf',
  QUEUED: 'Wartet',
  RUNNING: 'In Arbeit',
  REVIEW: 'Zur Prüfung',
  HANDOFF: 'Übergeben',
  ACCEPTED: 'Abgenommen',
  STOPPED: 'Gestoppt',
  FAILED: 'Fehler',
} as const satisfies Record<RunState, string>
export const agentInput = z
  .object({
    id: z.string().uuid(),
    projectId: z.string().min(1).nullish(),
    taskId: z.string().min(1).nullish(),
    ticket: z.boolean(),
    title: z.string().trim().min(1).max(160),
    brief: z.string().trim().min(1).max(12000),
    plan: z.array(agentProvider).min(1).max(3),
    start: z.boolean(),
  })
  .strict()
  .refine(
    (v) => !v.plan.includes('code') || (v.plan.length === 1 && !!v.projectId && v.ticket),
    'Für Claude Code ein Projektticket wählen.',
  )
  .refine((v) => !v.taskId || v.ticket)
export type AgentInput = z.infer<typeof agentInput>
export const agentAction = z.enum(['start', 'stop', 'accept', 'retry'])
export type AgentAction = z.infer<typeof agentAction>

export const agentResource = z.enum(['board', 'ci', 'workflows'])
export type AgentResource = z.infer<typeof agentResource>
export const resourceNames = {
  board: 'Offene Aufgaben',
  ci: 'CI-Status',
  workflows: 'n8n-Status',
} satisfies Record<AgentResource, string>

export type RunSummary = {
  resources?: AgentResource[]
  trace?: {
    provider: AgentProvider
    model: string
    position: number
    attempt: number
    inputTokens: number | null
    outputTokens: number | null
    startedAt?: string
    endedAt: string | null
    error: string | null
  }[]
  /** Address of the external Claude Code session of a repository hand-off. */
  link?: string | null
  progress?: { total: number; ready: number }
  goalId: string | null
  goalIndex: number | null
  goal: { title: string } | null
  latest?: { provider: AgentProvider; model: string; endedAt: string | null }
  id: string
  projectId: string | null
  taskId: string | null
  title: string
  state: RunState
  plan: AgentProvider[]
  attempt: number
  createdAt: string
  updatedAt: string
  error: string | null
}
export type RunDetail = RunSummary & {
  tickets?: (Pick<RunSummary, 'id' | 'title' | 'plan' | 'state'> & { brief: string })[]
  brief: string
  steps: {
    id: string
    position: number
    attempt: number
    provider: AgentProvider
    model: string
    request: string
    outputLimit?: number | null
    response: string | null
    inputTokens: number | null
    outputTokens: number | null
    startedAt: string
    endedAt: string | null
    error: string | null
  }[]
}
export type AgentOverview = {
  projects: { id: string; key: string; name: string; status: string; code: boolean }[]
  providers: {
    key: AgentProvider
    model: string
    configured: boolean
    endpoint: string
    active: number
    calls: number
    usageReported?: boolean
    tokens: number
  }[]
  runs: RunSummary[]
  more: boolean
  counts: Partial<Record<RunState, number>>
  infra: {
    databaseBytes: number
    worker: boolean
    redis: boolean
    runBytes: number
    stepBytes: number
    repos: { slug: string; branch: string; provider: string; projectId: string | null }[]
    workflows: { id: string; name: string; projectId: string | null; failStreak: number }[]
  }
}

export const goalInput = z
  .object({
    id: z.string().uuid(),
    projectId: z.string().min(1).optional(),
    objective: z.string().trim().min(1).max(4000),
    context: z.string().max(8000),
    resources: z.array(agentResource).max(3).optional(),
    allowed: z.array(agentProvider).min(1).max(4),
  })
  .strict()
export type GoalInput = z.infer<typeof goalInput>
