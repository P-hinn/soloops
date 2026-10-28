import { periodBounds } from '../src/services/tz.js'
import { isSameStart, keepsStop, timeStatus } from '../src/services/timeMath.js'
import { samplerHealth } from '../src/services/activity.js'
import { numberParts } from '../src/services/invoices.js'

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

const BERLIN = 'Europe/Berlin'
const iso = (b: { gte: Date; lt: Date }) => [b.gte.toISOString(), b.lt.toISOString()]

// ---------------------------------------------------------------------------
// The period
//
// `to` was `new Date('2026-10-24')`: midnight UTC, so the 24th itself was
// missing and every day ended at 02:00 local time in summer.
// ---------------------------------------------------------------------------

check(
  'ein Sommertag: 00:00 bis 00:00 Ortszeit, to inklusiv',
  iso(periodBounds('2026-10-24', '2026-10-24', BERLIN)),
  ['2026-10-23T22:00:00.000Z', '2026-10-24T22:00:00.000Z'],
)

check(
  'der Tag der Zeitumstellung (25.10.) hat 25 Stunden',
  iso(periodBounds('2026-10-25', '2026-10-25', BERLIN)),
  ['2026-10-24T22:00:00.000Z', '2026-10-25T23:00:00.000Z'],
)

{
  const b = periodBounds('2026-10-25', '2026-10-25', BERLIN)
  check('…also 90000 Sekunden', (b.lt.getTime() - b.gte.getTime()) / 1000, 90_000)
}

check(
  'ein Monat über die Umstellung: Sommerbeginn, Winterende',
  iso(periodBounds('2026-10-01', '2026-10-31', BERLIN)),
  ['2026-09-30T22:00:00.000Z', '2026-10-31T23:00:00.000Z'],
)

check(
  'der 31.10. zählt mit: 23:30 Ortszeit liegt drin',
  (() => {
    const b = periodBounds('2026-10-01', '2026-10-31', BERLIN)
    const late = new Date('2026-10-31T22:30:00.000Z')
    return late >= b.gte && late < b.lt
  })(),
  true,
)

check(
  'der Monatsletzte rollt in den nächsten Monat',
  iso(periodBounds('2026-12-31', '2026-12-31', BERLIN)),
  ['2026-12-30T23:00:00.000Z', '2026-12-31T23:00:00.000Z'],
)

check(
  'ein Zeitstempel bleibt wie er ist, to schließt den Moment ein',
  iso(periodBounds('2026-10-24T08:00:00Z', '2026-10-24T09:00:00Z', BERLIN)),
  ['2026-10-24T08:00:00.000Z', '2026-10-24T09:00:00.001Z'],
)

// ---------------------------------------------------------------------------
// The clock
//
// What produced the 3- and 6-second bookings of the 16th: start, start again
// (which stopped the first), stop, start.
// ---------------------------------------------------------------------------

check('59 Sekunden werden verworfen', keepsStop(59), false)
check('60 Sekunden bleiben', keepsStop(60), true)

const running = { projectId: 'p1', actionItemId: null, description: 'Review' }
check(
  'gleicher Start ohne Text: derselbe Timer',
  isSameStart(running, { ...running, description: '' }),
  true,
)
check('gleicher Start mit gleichem Text: derselbe Timer', isSameStart(running, running), true)
check(
  'neuer Text auf demselben Projekt: neue Arbeit',
  isSameStart(running, { ...running, description: 'Deploy' }),
  false,
)
check('anderes Projekt: neuer Timer', isSameStart(running, { ...running, projectId: 'p2' }), false)
check(
  'andere Aufgabe: neuer Timer',
  isSameStart(running, { ...running, actionItemId: 't1', description: '' }),
  false,
)

const ended = new Date()
check('läuft', timeStatus({ endedAt: null, billable: true, invoiceStatus: null }), 'running')
check('offen', timeStatus({ endedAt: ended, billable: true, invoiceStatus: null }), 'open')
check(
  'nicht abrechenbar',
  timeStatus({ endedAt: ended, billable: false, invoiceStatus: null }),
  'not_billable',
)
check(
  'auf Entwurf',
  timeStatus({ endedAt: ended, billable: true, invoiceStatus: 'DRAFT' }),
  'draft',
)
check('gestellt', timeStatus({ endedAt: ended, billable: true, invoiceStatus: 'SENT' }), 'billed')
check('bezahlt', timeStatus({ endedAt: ended, billable: true, invoiceStatus: 'PAID' }), 'billed')

// ---------------------------------------------------------------------------
// The sampler
// ---------------------------------------------------------------------------

const now = new Date('2026-10-28T12:00:00.000Z')
check('ohne Stichproben: none', samplerHealth(null, now, BERLIN).status, 'none')
check(
  'vor 2 Minuten: ok',
  samplerHealth(new Date('2026-10-28T11:58:00.000Z'), now, BERLIN).status,
  'ok',
)
{
  // The case that was reported: the last sample from the evening before.
  const h = samplerHealth(new Date('2026-10-27T21:03:00.000Z'), now, BERLIN)
  check('vom Vorabend: stale', h.status, 'stale')
  check('Alter in Minuten', h.ageMinutes, 897)
  check('Ortszeit statt UTC', h.lastSampleLocal, '27.10.2026, 22:03:00')
}

// ---------------------------------------------------------------------------
// Giving a draft's number back
// ---------------------------------------------------------------------------

check('Nummer zerlegt', numberParts('RE-2026-0002'), { year: 2026, seq: 2 })
check('anderes Präfix', numberParts('INV-X-2026-0123'), { year: 2026, seq: 123 })
check('von Hand vergeben: nichts zurückzugeben', numberParts('Sonder 7'), null)

console.log(`\n${pass} bestanden, ${fail} fehlgeschlagen`)
if (fail) process.exit(1)
