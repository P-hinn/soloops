import type { RunSummary } from '@soloops/shared'
import {
  activeNow,
  ago,
  flowSteps,
  groupRuns,
  headline,
  inFocus,
  isPartial,
  results,
  usageOf,
} from '../src/lib/agentFlow.js'

/**
 * The hub in sentences.
 *
 * Plain tsx like the other frontend tests. What is checked is the wording a
 * person reads: whose turn it is, what is running, where a result ended up.
 * A wrong line here is worse than a wrong colour — it sends someone looking
 * for code in soloops that only ever existed in a repository.
 */

let pass = 0,
  fail = 0

function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (ok) pass++
  else fail++
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}`)
  if (!ok) {
    console.log('        erwartet:', JSON.stringify(want))
    console.log('        bekommen:', JSON.stringify(got))
  }
}

const at = '2026-12-27T10:00:00.000Z'
function run(patch: Partial<RunSummary>): RunSummary {
  return {
    id: 'r',
    goalId: null,
    goalIndex: null,
    goal: null,
    projectId: 'p1',
    taskId: null,
    title: 'Auftrag',
    state: 'QUEUED',
    plan: ['claude'],
    attempt: 1,
    createdAt: at,
    updatedAt: at,
    error: null,
    ...patch,
  }
}
const step = (patch: Partial<NonNullable<RunSummary['trace']>[number]>) => ({
  provider: 'claude' as const,
  model: 'claude-opus-5-6',
  position: 0,
  attempt: 1,
  inputTokens: null,
  outputTokens: null,
  endedAt: at,
  error: null,
  ...patch,
})

const goal = run({ id: 'g1', goalIndex: 0, title: 'Relaunch planen', state: 'ACCEPTED' })
const ticket = (index: number, patch: Partial<RunSummary>) =>
  run({
    id: 't' + index,
    goalId: 'g1',
    goalIndex: index,
    goal: { title: goal.title },
    title: 'Ticket ' + index,
    ...patch,
  })

// ---------------------------------------------------------------------------
// Gruppen
// ---------------------------------------------------------------------------

const mixed = groupRuns([
  ticket(2, {}),
  goal,
  ticket(1, { state: 'REVIEW' }),
  run({ id: 'solo', title: 'Einzeln' }),
])
check('Ziel und Tickets bilden eine Gruppe, Einzelauftrag eine eigene', mixed.length, 2)
check(
  'Tickets stehen in Planreihenfolge',
  mixed[0]!.tickets.map((t) => t.id),
  ['t1', 't2'],
)
check('Titel kommt vom Ziel', mixed[0]!.title, 'Relaunch planen')
check(
  'ohne geladenes Ziel hilft der Titel am Ticket',
  groupRuns([ticket(1, {})])[0]!.title,
  'Relaunch planen',
)
check('Einzelauftrag trägt seinen eigenen Titel', mixed[1]!.title, 'Einzeln')

// ---------------------------------------------------------------------------
// Wer ist dran
// ---------------------------------------------------------------------------

const line = (...rows: RunSummary[]) => headline(groupRuns(rows)[0]!)

check('Fehler schlägt alles', line(goal, ticket(1, { state: 'FAILED' }), ticket(2, {})), {
  tone: 'failed',
  text: '„Ticket 1“ ist fehlgeschlagen. Folgetickets warten, bis du es wiederholst.',
})
check('gescheiterte Planung sagt, dass nichts entstand', line({ ...goal, state: 'FAILED' }), {
  tone: 'failed',
  text: 'Planung fehlgeschlagen. Es wurden keine Tickets erstellt.',
})
check(
  'laufendes Ticket nennt das Modell, das gerade arbeitet',
  line(
    goal,
    ticket(1, { state: 'REVIEW' }),
    ticket(2, {
      state: 'RUNNING',
      latest: { provider: 'openai', model: 'gpt-6.3-astra', endedAt: null },
    }),
  ),
  { tone: 'running', text: '„Ticket 2“ läuft bei ChatGPT (OpenAI).' },
)
check(
  'zwischen zwei Schritten wird kein Modell behauptet',
  line(
    goal,
    ticket(1, {
      state: 'RUNNING',
      latest: { provider: 'openai', model: 'gpt-6.3-astra', endedAt: at },
    }),
  ),
  { tone: 'running', text: '„Ticket 1“ läuft.' },
)
check('laufende Planung', line({ ...goal, state: 'RUNNING' }), {
  tone: 'running',
  text: 'Der Plan wird gerade erstellt.',
})
// The worker starts a ticket as soon as every earlier one is in review or
// accepted. A text result that waits for approval therefore holds nothing up.
check(
  'ein Text in Prüfung hält das nächste Ticket nicht auf',
  line(goal, ticket(1, { state: 'REVIEW' }), ticket(2, {})),
  {
    tone: 'review',
    text: '„Ticket 1“ wartet auf deine Abnahme. „Ticket 2“ wartet auf einen freien Worker.',
  },
)
check(
  'Fehler im letzten Ticket: niemand wartet dahinter',
  line(goal, ticket(1, { state: 'ACCEPTED' }), ticket(2, { state: 'FAILED' })),
  { tone: 'failed', text: '„Ticket 2“ ist fehlgeschlagen. Du kannst es wiederholen.' },
)
check(
  'nach dem dritten Versuch wird kein Wiederholen mehr versprochen',
  line(goal, ticket(1, { state: 'FAILED', attempt: 3 }), ticket(2, {})),
  {
    tone: 'failed',
    text: '„Ticket 1“ ist fehlgeschlagen. Alle drei Versuche sind verbraucht, die Folgetickets starten nicht mehr.',
  },
)
check(
  'dritter Versuch im letzten Ticket',
  line(goal, ticket(1, { state: 'FAILED', attempt: 3 })).text,
  '„Ticket 1“ ist fehlgeschlagen. Alle drei Versuche sind verbraucht.',
)

// ---------------------------------------------------------------------------
// Ausschnitte: ein Filter oder das Seitenende lässt Tickets eines Ziels weg
// ---------------------------------------------------------------------------

const planned = { ...goal, progress: { total: 3, ready: 1 } }
check(
  'alle Tickets geladen: kein Ausschnitt',
  isPartial(groupRuns([goal, ticket(1, {})])[0]!),
  false,
)
check(
  'weniger Tickets als geplant: Ausschnitt',
  isPartial(groupRuns([planned, ticket(1, { state: 'ACCEPTED' })])[0]!),
  true,
)
check('Ticket ohne sein Ziel: Ausschnitt', isPartial(groupRuns([ticket(2, {})])[0]!), true)
check('Einzelauftrag ist nie ein Ausschnitt', isPartial(groupRuns([run({})])[0]!), false)
check(
  'ein Ausschnitt aus Abgenommenem behauptet nicht, alles sei abgenommen',
  line(planned, ticket(1, { state: 'ACCEPTED' })),
  { tone: 'draft', text: 'Ausschnitt · 1 von 3 Tickets dieses Ziels sichtbar.' },
)
check(
  'Ausschnitt ohne das Ziel selbst',
  line(ticket(2, { state: 'ACCEPTED' }), ticket(3, { state: 'ACCEPTED' })),
  { tone: 'draft', text: 'Ausschnitt · nur 2 Tickets dieses Ziels sichtbar.' },
)
check('ein wartendes Ticket im Ausschnitt verspricht keinen Worker', line(ticket(2, {})), {
  tone: 'draft',
  text: 'Ausschnitt · nur ein Ticket dieses Ziels sichtbar.',
})
check(
  'ein Fehler bleibt auch im Ausschnitt ein Fehler',
  line(planned, ticket(2, { state: 'FAILED' })).tone,
  'failed',
)
check(
  'Abnahme im Ausschnitt sagt nichts über das, was danach kommt',
  line(planned, ticket(1, { state: 'REVIEW' }), ticket(2, {})).text,
  '„Ticket 1“ wartet auf deine Abnahme.',
)

// ---------------------------------------------------------------------------
// Kacheln: was eine Kachel zählt, muss ihr Klick auch zeigen
// ---------------------------------------------------------------------------

const both = groupRuns([goal, ticket(1, { state: 'REVIEW' }), ticket(2, { state: 'RUNNING' })])[0]!
check('die Überschrift nennt das laufende Ticket', headline(both).tone, 'running')
check('trotzdem gehört das Ziel zu „Wartet auf dich“', inFocus(both, 'review'), true)
check('und zu „Läuft“', inFocus(both, 'running'), true)
check('aber nicht zu „Blockiert“', inFocus(both, 'failed'), false)
check(
  'eine Übergabe zählt zu „Wartet auf dich“',
  inFocus(groupRuns([goal, ticket(1, { state: 'HANDOFF' })])[0]!, 'review'),
  true,
)
check(
  'die Warteschlange zählt zu „Läuft“',
  inFocus(groupRuns([goal, ticket(1, {})])[0]!, 'running'),
  true,
)
check(
  'Abgenommenes gehört zu keiner Kachel',
  (['running', 'review', 'failed'] as const).some((f) =>
    inFocus(groupRuns([goal, ticket(1, { state: 'ACCEPTED' })])[0]!, f),
  ),
  false,
)
check(
  'mehrere Ergebnisse werden gezählt, eine Übergabe zählt mit',
  line(goal, ticket(1, { state: 'REVIEW' }), ticket(2, { state: 'HANDOFF' })),
  { tone: 'review', text: '2 Ergebnisse warten auf deine Abnahme.' },
)
check('nur Warteschlange', line(goal, ticket(1, {})), {
  tone: 'waiting',
  text: '„Ticket 1“ wartet auf einen freien Worker.',
})
check('alles abgenommen', line(goal, ticket(1, { state: 'ACCEPTED' })), {
  tone: 'done',
  text: 'Alle Ergebnisse sind abgenommen.',
})
check('gestoppt', line(goal, ticket(1, { state: 'STOPPED' })).tone, 'stopped')
check('Entwurf', line(run({ state: 'DRAFT' })).tone, 'draft')

// ---------------------------------------------------------------------------
// Ablauf
// ---------------------------------------------------------------------------

const reviewed = groupRuns([
  goal,
  ticket(1, {
    state: 'RUNNING',
    plan: ['claude', 'openai', 'claude'],
    resources: ['board'],
    trace: [
      step({ inputTokens: 100, outputTokens: 20 }),
      step({ provider: 'openai', model: 'gpt-6.3-astra', position: 1, endedAt: null }),
    ],
  }),
])[0]!
const steps = flowSteps(reviewed)
check(
  'Planung, dann Entwurf, Prüfung, Überarbeitung',
  steps.map((s) => s.title),
  ['Planung', '1 · Ticket 1 · Entwurf', '1 · Ticket 1 · Prüfung', '1 · Ticket 1 · Überarbeitung'],
)
check(
  'erledigter Schritt, laufender Schritt, wartender Schritt',
  steps.map((s) => s.label),
  ['Plan erstellt', 'Erledigt', 'In Arbeit', 'Wartet'],
)
check('Datenquellen stehen am Ticket, nicht an der Planung', steps[0]!.sources, [])
check('Datenquellen des Tickets', steps[1]!.sources, ['board'])
check('Verbrauch zählt Aufrufe und nur gemeldete Tokens', usageOf(steps), {
  calls: 2,
  reported: 1,
  tokens: 120,
})

const retried = flowSteps(
  groupRuns([
    run({
      id: 'solo',
      state: 'FAILED',
      attempt: 2,
      plan: ['claude', 'openai'],
      trace: [
        step({}),
        step({ position: 1, error: 'Limit' }),
        step({ position: 1, attempt: 2, error: 'Limit' }),
      ],
    }),
  ])[0]!,
)
check(
  'der gescheiterte Schritt ist der Fehler, nicht der erledigte davor',
  retried.map((s) => s.state),
  ['ACCEPTED', 'FAILED'],
)
check('Einzelauftrag benennt seine Schritte nach der Rolle', retried[1]!.title, 'Prüfung')
check(
  'eine einzelne Code-Übergabe heißt nicht „Entwurf“',
  flowSteps(groupRuns([run({ state: 'HANDOFF', plan: ['code'] })])[0]!).map((s) => s.title),
  ['Übergabe an Claude Code'],
)
check('Versuche bleiben sichtbar', retried[1]!.trace.length, 2)

// ---------------------------------------------------------------------------
// Gerade aktiv
// ---------------------------------------------------------------------------

const busy = activeNow([
  { ...goal, state: 'RUNNING', trace: [step({ endedAt: null, startedAt: at })] },
  ticket(1, {
    state: 'RUNNING',
    plan: ['claude', 'openai'],
    trace: [step({}), step({ provider: 'openai', model: 'gpt', position: 1, endedAt: null })],
  }),
  ticket(2, {
    state: 'RUNNING',
    plan: ['code'],
    trace: [step({ provider: 'code', endedAt: null })],
  }),
  // Between two steps nothing is open, so nothing is claimed.
  ticket(3, { state: 'RUNNING', plan: ['claude', 'openai'], trace: [step({})] }),
  ticket(4, { state: 'REVIEW', trace: [step({})] }),
])
check(
  'nur offene Modellaufrufe',
  busy.map((a) => a.id),
  ['g1', 't1', 't2'],
)
check(
  'jeder Aufruf sagt, was das Modell gerade tut',
  busy.map((a) => a.phase),
  ['plant die Tickets', 'schreibt: Prüfung', 'übergibt an die Repository-Routine'],
)
check('die Planung gehört zu keinem anderen Ziel', busy[0]!.goal, undefined)
check('ein Ticket nennt sein Ziel', busy[1]!.goal, 'Relaunch planen')
check('Startzeit des offenen Aufrufs', busy[0]!.since, at)

// ---------------------------------------------------------------------------
// Wo das Ergebnis liegt
// ---------------------------------------------------------------------------

const repos = [
  { slug: 'acme/web', branch: 'main', provider: 'github', projectId: 'p1' },
  { slug: 'acme/other', branch: 'main', provider: 'github', projectId: 'p2' },
  { slug: 'acme/loose', branch: 'main', provider: 'github', projectId: null },
]
const out = results(
  [
    goal,
    ticket(1, {
      state: 'ACCEPTED',
      taskId: 'a1',
      // Must never surface: only a repository hand-off has a session.
      link: 'https://claude.ai/code/not_for_text',
      updatedAt: '2026-12-27T09:00:00.000Z',
      latest: { provider: 'openai', model: 'gpt-6.3-astra', endedAt: at },
    }),
    ticket(2, {
      state: 'HANDOFF',
      plan: ['code'],
      link: 'https://claude.ai/code/session_1',
      updatedAt: '2026-12-27T11:00:00.000Z',
    }),
    ticket(3, { state: 'RUNNING' }),
    ticket(4, { state: 'REVIEW', updatedAt: '2026-12-27T10:00:00.000Z' }),
  ],
  repos,
)
check(
  'nur Fertiges, das Neueste zuerst, ohne den Plan',
  out.map((r) => r.id),
  ['t2', 't4', 't1'],
)
check(
  'eine Übergabe sagt, dass die Sitzung extern weiterarbeitet',
  out[0]!.place,
  'An Claude Code übergeben · die Sitzung arbeitet extern weiter und legt Branch oder Pull Request in acme/web an',
)
check(
  'abgenommener Code liegt im Repository des Projekts, nicht in soloops',
  results([ticket(1, { state: 'ACCEPTED', plan: ['code'] })], repos)[0]!.place,
  'Claude-Code-Sitzung · Änderungen als Branch oder Pull Request in acme/web',
)
check('Code verlinkt die Sitzung', out[0]!.link, 'https://claude.ai/code/session_1')
check('Text ohne Ticket', out[1]!.place, 'Text in soloops')
check('Text am Ticket', out[2]!.place, 'Text in soloops · verknüpft mit dem Board-Ticket')
check('Text bekommt nie einen externen Link', out[2]!.link, undefined)
check('Modell des Ergebnisses', out[2]!.model, 'ChatGPT (OpenAI) · gpt-6.3-astra')
check(
  'ohne bekanntes Repository wird keines erfunden',
  results([ticket(1, { state: 'ACCEPTED', plan: ['code'], projectId: 'p9' })], repos)[0]!.place,
  'Claude-Code-Sitzung · Änderungen als Branch oder Pull Request im Repository der Routine',
)
check(
  'ein Repository ohne Projekt gehört zu keinem Auftrag ohne Projekt',
  results([ticket(1, { state: 'HANDOFF', plan: ['code'], projectId: null })], repos)[0]!.place,
  'An Claude Code übergeben · die Sitzung arbeitet extern weiter und legt Branch oder Pull Request im Repository der Routine an',
)

// ---------------------------------------------------------------------------
// Dauer
// ---------------------------------------------------------------------------

const base = Date.parse(at)
check('Sekunden', ago(at, base + 34_000), 'seit 34 s')
check('Minuten', ago(base, base + 12 * 60_000 + 59_000), 'seit 12 min')
check('Stunden', ago(base, base + 3 * 3_600_000), 'seit 3 h')
check('Tage', ago(base, base + 49 * 3_600_000), 'seit 2 T')
check('Uhr geht nach: nie negativ', ago(base, base - 5000), 'seit 0 s')
check('ohne Zeitpunkt keine Angabe', ago(null, base), '')
check('kaputter Zeitpunkt keine Angabe', ago('gestern', base), '')

// ---------------------------------------------------------------------------

console.log(`\n${pass} bestanden, ${fail} fehlgeschlagen`)
if (fail > 0) process.exit(1)
