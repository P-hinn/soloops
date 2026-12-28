import {
  agentLabels,
  providerNames,
  type AgentOverview,
  type AgentProvider,
  type AgentResource,
  type RunState,
  type RunSummary,
} from '@soloops/shared'

/**
 * The hub in sentences.
 *
 * The API lists assignments; a person asks other questions: what is running,
 * what waits for me, where did the result go. Everything here turns the list
 * into those answers and nothing here talks to the network, so the wording is
 * covered by plain tests.
 */

export type Group = { id: string; goal?: RunSummary; title: string; tickets: RunSummary[] }

/** A goal with its tickets, or a single manual assignment on its own. */
export function groupRuns(runs: RunSummary[]): Group[] {
  const buckets = new Map<string, RunSummary[]>()
  for (const run of runs) {
    const key = run.goalId ?? run.id
    buckets.set(key, [...(buckets.get(key) ?? []), run])
  }
  return [...buckets.entries()].map(([id, rows]) => {
    const goal = rows.find((r) => r.goalIndex === 0)
    return {
      id,
      goal,
      title: goal?.title ?? rows[0]?.goal?.title ?? rows[0]?.title ?? '',
      tickets: rows
        .filter((r) => r.goalIndex !== 0)
        .sort((a, b) => (a.goalIndex ?? 0) - (b.goalIndex ?? 0)),
    }
  })
}

/** Planning run first, then the tickets in their order. */
function rowsOf(group: Group): RunSummary[] {
  return group.goal ? [group.goal, ...group.tickets] : group.tickets
}

/**
 * Only some rows of this goal are loaded: a filter left the others out, or the
 * page ended in the middle of it. Nothing may be claimed about the whole goal.
 */
export function isPartial(group: Group): boolean {
  if (!group.goal) return group.tickets.some((t) => t.goalId != null)
  return group.tickets.length < (group.goal.progress?.total ?? 0)
}

/** What a tile of the live strip counts, as states of single assignments. */
export type Focus = 'running' | 'review' | 'failed'
const focusStates: Record<Focus, RunState[]> = {
  running: ['RUNNING', 'QUEUED'],
  review: ['REVIEW', 'HANDOFF'],
  failed: ['FAILED'],
}

/**
 * Whether a goal belongs to what a tile counts.
 *
 * Asked of the rows, not of the headline: a goal whose second ticket runs
 * while the first waits for approval reads "läuft" and still belongs to both.
 */
export function inFocus(group: Group, focus: Focus): boolean {
  return rowsOf(group).some((r) => focusStates[focus].includes(r.state))
}

type Trace = NonNullable<RunSummary['trace']>[number]
export type FlowStep = {
  /** The assignment this step belongs to. Opening the step opens that. */
  id: string
  position: number
  state: RunState
  label: string
  title: string
  provider: AgentProvider
  trace: Trace[]
  last?: Trace
  sources: AgentResource[]
  planning: boolean
}

const roles = ['Entwurf', 'Prüfung', 'Überarbeitung']

/** One card per model call that is planned or has happened, in order. */
export function flowSteps(group: Group): FlowStep[] {
  return rowsOf(group).flatMap((row) =>
    row.plan.map((provider, position) => {
      const trace = row.trace?.filter((s) => s.position === position) ?? []
      const last = trace.at(-1)
      const planning = row.goalIndex === 0
      const state: RunState =
        last?.endedAt && !last.error && position < row.plan.length - 1
          ? 'ACCEPTED'
          : last?.error && last.attempt === row.attempt && row.state !== 'STOPPED'
            ? 'FAILED'
            : !last && position > 0 && row.state !== 'STOPPED'
              ? 'QUEUED'
              : row.state
      const label =
        state === 'ACCEPTED' && planning
          ? 'Plan erstellt'
          : state === 'ACCEPTED' && position < row.plan.length - 1
            ? 'Erledigt'
            : agentLabels[state]
      const name = row.goalIndex ? row.goalIndex + ' · ' + row.title : row.title
      return {
        id: row.id,
        position,
        state,
        label,
        provider,
        trace,
        last,
        planning,
        title: planning
          ? 'Planung'
          : !row.goalIndex
            ? provider === 'code'
              ? 'Übergabe an Claude Code'
              : roles[position]!
            : row.plan.length > 1
              ? name + ' · ' + roles[position]
              : name,
        sources: planning ? [] : (row.resources ?? []),
      }
    }),
  )
}

export type Usage = { calls: number; reported: number; tokens: number }

export function usageOf(steps: FlowStep[]): Usage {
  const calls = steps.flatMap((s) => s.trace)
  const reported = calls.filter((s) => s.inputTokens != null || s.outputTokens != null)
  return {
    calls: calls.length,
    reported: reported.length,
    tokens: reported.reduce((sum, s) => sum + (s.inputTokens ?? 0) + (s.outputTokens ?? 0), 0),
  }
}

export type Tone = 'running' | 'review' | 'failed' | 'waiting' | 'done' | 'stopped' | 'draft'
export type Headline = { tone: Tone; text: string }

/**
 * The one line that says where a goal stands and whose turn it is.
 *
 * A failure outranks everything: later tickets wait for it. Work in progress
 * comes before results that wait for approval, because those are still
 * mentioned on their own in the list of results.
 *
 * The worker starts a ticket once every earlier ticket of its goal is in
 * review or accepted, so a result that waits for approval holds nothing up.
 * A repository hand-off is always the last ticket and stopping a ticket stops
 * everything after it: a queued ticket without a failure before it only ever
 * waits for the worker.
 */
export function headline(group: Group): Headline {
  const rows = rowsOf(group)
  const partial = isPartial(group)
  const index = (r: RunSummary) => r.goalIndex ?? 0
  const first = (state: RunState) => rows.find((r) => r.state === state)
  const failed = first('FAILED')
  if (failed) {
    if (failed.goalIndex === 0)
      return {
        tone: 'failed',
        text: 'Planung fehlgeschlagen. Es wurden keine Tickets erstellt.',
      }
    const waits = rows.some((r) => index(r) > index(failed) && r.state === 'QUEUED')
    return {
      tone: 'failed',
      text:
        `„${failed.title}“ ist fehlgeschlagen.` +
        (failed.attempt < 3
          ? waits
            ? ' Folgetickets warten, bis du es wiederholst.'
            : ' Du kannst es wiederholen.'
          : waits
            ? ' Alle drei Versuche sind verbraucht, die Folgetickets starten nicht mehr.'
            : ' Alle drei Versuche sind verbraucht.'),
    }
  }
  const running = first('RUNNING')
  if (running) {
    const provider = running.latest?.endedAt === null ? running.latest.provider : undefined
    return {
      tone: 'running',
      text:
        running.goalIndex === 0
          ? 'Der Plan wird gerade erstellt.'
          : `„${running.title}“ läuft${provider ? ' bei ' + providerNames[provider] : ''}.`,
    }
  }
  const review = rows.filter((r) => r.state === 'REVIEW' || r.state === 'HANDOFF')
  const queued = first('QUEUED')
  const next = queued ? `„${queued.title}“ wartet auf einen freien Worker.` : ''
  if (review.length)
    return {
      tone: 'review',
      text:
        (review.length === 1
          ? `„${review[0]!.title}“ wartet auf deine Abnahme.`
          : `${review.length} Ergebnisse warten auf deine Abnahme.`) +
        // What comes next depends on rows that may not be loaded.
        (next && !partial ? ' ' + next : ''),
    }
  if (partial) {
    const total = group.goal?.progress?.total
    const n = group.tickets.length
    return {
      tone: 'draft',
      text: total
        ? `Ausschnitt · ${n} von ${total} Tickets dieses Ziels sichtbar.`
        : `Ausschnitt · nur ${n === 1 ? 'ein Ticket' : n + ' Tickets'} dieses Ziels sichtbar.`,
    }
  }
  if (queued) return { tone: 'waiting', text: next }
  if (first('DRAFT')) return { tone: 'draft', text: 'Entwurf. Noch nicht gestartet.' }
  if (first('STOPPED')) return { tone: 'stopped', text: 'Gestoppt.' }
  return {
    tone: 'done',
    text: group.tickets.length ? 'Alle Ergebnisse sind abgenommen.' : 'Abgeschlossen.',
  }
}

export type Activity = {
  id: string
  title: string
  goal?: string
  provider: AgentProvider
  model: string
  phase: string
  since?: string
}

/** Model calls that are open right now. */
export function activeNow(runs: RunSummary[]): Activity[] {
  return runs
    .filter((r) => r.state === 'RUNNING')
    .flatMap((r) => {
      const open = r.trace?.filter((s) => !s.endedAt).at(-1)
      if (!open) return []
      return [
        {
          id: r.id,
          title: r.title,
          goal: r.goalIndex === 0 ? undefined : r.goal?.title,
          provider: open.provider,
          model: open.model,
          phase:
            r.goalIndex === 0
              ? 'plant die Tickets'
              : open.provider === 'code'
                ? 'übergibt an die Repository-Routine'
                : r.plan.length > 1
                  ? 'schreibt: ' + roles[open.position]
                  : 'schreibt das Ergebnis',
          since: open.startedAt,
        },
      ]
    })
}

export type Result = {
  id: string
  title: string
  goal?: string
  kind: 'text' | 'code'
  state: RunState
  /** Where the outcome lives, in one sentence. */
  place: string
  /** The external session of a repository hand-off. */
  link?: string
  taskId: string | null
  model?: string
  updatedAt: string
}

/**
 * Everything that produced an outcome, newest first, with where it ended up.
 *
 * Text stays in soloops. Code never does: a hand-off starts a Claude Code
 * session that works in the connected repository, so the place named here is
 * that session and the repository it was given.
 */
export function results(runs: RunSummary[], repos: AgentOverview['infra']['repos']): Result[] {
  return runs
    .filter((r) => r.goalIndex !== 0 && ['REVIEW', 'HANDOFF', 'ACCEPTED'].includes(r.state))
    .map((r) => {
      const code = r.plan.at(-1) === 'code'
      const names = repos.filter((repo) => repo.projectId && repo.projectId === r.projectId)
      const where = names.length
        ? 'in ' + names.map((repo) => repo.slug).join(', ')
        : 'im Repository der Routine'
      return {
        id: r.id,
        title: r.title,
        goal: r.goal?.title,
        kind: code ? ('code' as const) : ('text' as const),
        state: r.state,
        place: code
          ? r.state === 'HANDOFF'
            ? `An Claude Code übergeben · die Sitzung arbeitet extern weiter und legt Branch oder Pull Request ${where} an`
            : `Claude-Code-Sitzung · Änderungen als Branch oder Pull Request ${where}`
          : r.taskId
            ? 'Text in soloops · verknüpft mit dem Board-Ticket'
            : 'Text in soloops',
        link: code ? (r.link ?? undefined) : undefined,
        taskId: r.taskId,
        model: r.latest ? providerNames[r.latest.provider] + ' · ' + r.latest.model : undefined,
        updatedAt: r.updatedAt,
      }
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** `vor 3 min`, `vor 2 h` — coarse on purpose, the list refreshes itself. */
export function ago(from: number | string | null | undefined, now = Date.now()): string {
  const start = typeof from === 'string' ? Date.parse(from) : from
  if (!start || Number.isNaN(start)) return ''
  const seconds = Math.max(0, Math.round((now - start) / 1000))
  if (seconds < 60) return `seit ${seconds} s`
  if (seconds < 3600) return `seit ${Math.floor(seconds / 60)} min`
  if (seconds < 86400) return `seit ${Math.floor(seconds / 3600)} h`
  return `seit ${Math.floor(seconds / 86400)} T`
}
