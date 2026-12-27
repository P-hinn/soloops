/**
 * Invoice numbers against a real database.
 *
 * invoices.test.ts covers the formatting; this covers the thing only
 * Postgres can tell you: that twenty invoices issued at the same moment get
 * twenty different numbers, with no gap. The old implementation read
 * `max(number)` and added one, so it could not — and a gap or a duplicate in
 * a sequential invoice series is a legal problem, not a race to shrug at.
 *
 * Not part of `npm test`, which stays database-free. Run it against a
 * throwaway database:
 *
 *     docker run -d --name soloops-invoicetest -e POSTGRES_PASSWORD=test \
 *       -e POSTGRES_USER=test -e POSTGRES_DB=invoicetest -p 55433:5432 postgres:17-alpine
 *     DATABASE_URL="postgresql://test:test@localhost:55433/invoicetest?schema=public" \
 *       npx prisma migrate deploy --schema prisma/schema.prisma
 *     npm -w @soloops/core run test:invoices
 */
import { nextBillingDay, runInvoicePlans } from '../src/services/invoicePlans.js'
import { dbRaw, prisma } from '../src/db.js'
import { deleteInvoice, invoiceFromTime, nextInvoiceNumber } from '../src/services/invoices.js'
import { listTime, startTimer, stopEntry, timeReport, updateTime } from '../src/services/time.js'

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

// The same guard as sync.integration.ts: this test empties tables.
if (!process.env.DATABASE_URL?.includes('invoicetest')) {
  console.error(
    'Refuse: DATABASE_URL muss auf eine Wegwerf-Datenbank zeigen (Name enthaelt "invoicetest").\n' +
      'Dieser Test leert Tabellen.',
  )
  process.exit(1)
}

// Children before parents, over the raw client so the sync log stays out of
// it — the op log has nothing to do with what is being tested here.
async function reset() {
  await dbRaw.timeEntry.deleteMany({})
  await dbRaw.project.deleteMany({})
  await dbRaw.invoiceItem.deleteMany({})
  await dbRaw.invoice.deleteMany({})
  await dbRaw.invoiceSequence.deleteMany({})
  await dbRaw.client.deleteMany({})
}

await reset()

const client = await dbRaw.client.create({
  data: { name: 'Testkunde', paymentTermDays: 14 },
})

/** One invoice, exactly the way routes/invoices.ts writes it. */
function issue(year: number) {
  return prisma.$transaction(async (tx) =>
    tx.invoice.create({
      data: {
        number: await nextInvoiceNumber(tx, 'RE', year),
        clientId: client.id,
        issueDate: new Date(`${year}-06-01T10:00:00Z`),
        dueDate: new Date(`${year}-06-15T10:00:00Z`),
      },
      select: { number: true },
    }),
  )
}

// --- Twenty at once ---------------------------------------------------------

const issued = await Promise.all(Array.from({ length: 20 }, () => issue(2026)))
const numbers = issued.map((i) => i.number).sort()

check('zwanzig gleichzeitige Rechnungen ergeben zwanzig Nummern', numbers.length, 20)
check('und keine davon doppelt', new Set(numbers).size, 20)
check(
  'und sie sind lueckenlos von 1 bis 20',
  numbers,
  Array.from({ length: 20 }, (_, i) => `RE-2026-${String(i + 1).padStart(4, '0')}`),
)

const counter = await dbRaw.invoiceSequence.findUnique({ where: { year: 2026 } })
check('der Zaehler steht danach auf 20', counter?.last, 20)

// --- A new year starts at one -----------------------------------------------

const next = await issue(2027)
check('das neue Jahr beginnt wieder bei eins', next.number, 'RE-2027-0001')
check(
  'und das alte Jahr bleibt, wo es war',
  (await dbRaw.invoiceSequence.findUnique({ where: { year: 2026 } }))?.last,
  20,
)

// --- A rolled back invoice must not burn a number ---------------------------

const before = (await dbRaw.invoiceSequence.findUnique({ where: { year: 2026 } }))?.last
try {
  await prisma.$transaction(async (tx) => {
    await nextInvoiceNumber(tx, 'RE', 2026)
    throw new Error('abbruch')
  })
} catch {
  // expected
}
check(
  'eine abgebrochene Rechnung verbrennt keine Nummer',
  (await dbRaw.invoiceSequence.findUnique({ where: { year: 2026 } }))?.last,
  before,
)

const after = await issue(2026)
check('die naechste Nummer folgt direkt auf die letzte', after.number, 'RE-2026-0021')

// --- A deleted draft gives its number back ----------------------------------
//
// Only the last one drawn: the numbers after an older draft may have gone out.

const draftId = (await dbRaw.invoice.findUniqueOrThrow({ where: { number: 'RE-2026-0021' } })).id
await deleteInvoice(draftId)
check(
  'der zuletzt vergebene Entwurf gibt seine Nummer zurueck',
  (await dbRaw.invoiceSequence.findUnique({ where: { year: 2026 } }))?.last,
  20,
)
check('die naechste Rechnung bekommt sie wieder', (await issue(2026)).number, 'RE-2026-0021')

const olderId = (await dbRaw.invoice.findUniqueOrThrow({ where: { number: 'RE-2026-0005' } })).id
await deleteInvoice(olderId)
check(
  'ein aelterer Entwurf laesst den Zaehler stehen',
  (await dbRaw.invoiceSequence.findUnique({ where: { year: 2026 } }))?.last,
  21,
)

await dbRaw.invoice.update({ where: { number: 'RE-2026-0021' }, data: { status: 'SENT' } })
const sentId = (await dbRaw.invoice.findUniqueOrThrow({ where: { number: 'RE-2026-0021' } })).id
check(
  'eine gestellte Rechnung laesst sich nicht loeschen',
  await deleteInvoice(sentId).then(
    () => 'geloescht',
    (err: Error) => err.message,
  ),
  'Gestellte Rechnungen dürfen nicht gelöscht werden — bitte stornieren',
)

// --- The clock ----------------------------------------------------------------
//
// What left three bookings of 3 to 6 seconds on the 16th: starts racing each
// other, and stops nobody meant.

const project = await dbRaw.project.create({
  data: { key: 'TEST', name: 'Testprojekt', clientId: client.id, hourlyRateCents: 10_000 },
})
const start = (description = '') =>
  startTimer({ projectId: project.id, description, billable: true, tags: [], source: 'TIMER' })

const racing = await Promise.all(Array.from({ length: 5 }, () => start()))
check('fuenf gleichzeitige Starts ergeben einen Timer', new Set(racing.map((e) => e.id)).size, 1)
check(
  'und genau einen laufenden Eintrag',
  await dbRaw.timeEntry.count({ where: { endedAt: null } }),
  1,
)

const fresh = await stopEntry(racing[0]!.id)
check('ein Stopp unter einer Minute verwirft', fresh.discarded, true)
check('und der Eintrag ist weg', await dbRaw.timeEntry.count({}), 0)

const first = await start('Konzept')
await dbRaw.timeEntry.update({
  where: { id: first.id },
  data: { startedAt: new Date(Date.now() - 30 * 60_000) },
})
check('derselbe Start nochmal ist derselbe Timer', (await start()).id, first.id)
const second = await start('Umsetzung')
check('ein neuer Text startet neu', second.id !== first.id, true)
const kept = await dbRaw.timeEntry.findUniqueOrThrow({ where: { id: first.id } })
check('der alte bleibt gestoppt stehen', kept.endedAt !== null && kept.durationSec >= 1800, true)

const quick = await start('Versehen')
check(
  'der kurze Vorgaenger wird beim Umschalten verworfen',
  await dbRaw.timeEntry.count({ where: { id: second.id } }),
  0,
)

await dbRaw.timeEntry.update({
  where: { id: quick.id },
  data: { description: '', startedAt: new Date(Date.now() - 10 * 60_000) },
})
const unnamed = await stopEntry(quick.id)
check('ohne Beschreibung wird nachgefragt', unnamed.needsDescription, true)

const named = await start()
await dbRaw.timeEntry.update({
  where: { id: named.id },
  data: { startedAt: new Date(Date.now() - 10 * 60_000) },
})
const described = await stopEntry(named.id, { description: '  Review  ' })
check('die Beschreibung beim Stopp wird uebernommen', described.description, 'Review')
check('und dann wird nicht mehr gefragt', described.needsDescription, false)

// --- A booking on an invoice ----------------------------------------------------

const onInvoice = await dbRaw.invoice.create({
  data: {
    number: 'TEST-1',
    clientId: client.id,
    issueDate: new Date(),
    dueDate: new Date(),
    items: {
      create: {
        position: 1,
        description: 'x',
        quantity: 1,
        unit: 'Std.',
        unitPriceCents: 1,
        amountCents: 1,
      },
    },
  },
  include: { items: true },
})
await dbRaw.timeEntry.update({
  where: { id: named.id },
  data: { invoiceItemId: onInvoice.items[0]!.id },
})
const listed = await listTime({ projectId: project.id })
check(
  'die Liste nennt Status und Rechnung',
  listed.find((e) => e.id === named.id)?.status +
    ' ' +
    listed.find((e) => e.id === named.id)?.invoice?.number,
  'draft TEST-1',
)
check(
  'auf einem Entwurf laesst sich der Eintrag korrigieren',
  (await updateTime(named.id, { description: 'Review 2' })).description,
  'Review 2',
)
await dbRaw.invoice.update({ where: { id: onInvoice.id }, data: { status: 'SENT' } })
check(
  'auf einer gestellten Rechnung nicht',
  await updateTime(named.id, { description: 'nachher' }).then(
    () => 'geaendert',
    (err: Error) => err.message,
  ),
  'Eintrag steht auf einer gestellten Rechnung',
)
check(
  'und die Liste sagt billed',
  (await listTime({ projectId: project.id })).find((e) => e.id === named.id)?.status,
  'billed',
)

// Two drafts compete for the same hours across a rate change.
await dbRaw.timeEntry.createMany({
  data: [10000, 12000, 10000].map((rateCents, i) => ({
    projectId: project.id,
    clientId: client.id,
    rateCents,
    durationSec: 3600,
    startedAt: new Date(Date.UTC(2024, 1, 29, i + 8)),
    endedAt: new Date(Date.UTC(2024, 1, 29, i + 9)),
  })),
})
const report = await timeReport('2024-02-01', '2024-02-29')
check('Auswertung verwendet gebuchte Stundensätze', report.totalValueCents, 32000)
check('alle Stunden sind offen', report.unbilledSeconds, 10800)
check('alle Buchungen im Bericht', report.entryCount, 3)
const createDraft = () =>
  invoiceFromTime(
    {
      clientId: client.id,
      from: '2024-02-01',
      to: '2024-02-29',
      groupByProject: true,
    },
    'Europe/Berlin',
  )
const attempts = await Promise.allSettled([createDraft(), createDraft()])
check(
  'nur ein Entwurf beansprucht die Zeiten',
  attempts.filter((a) => a.status === 'fulfilled').length,
  1,
)
const winner = attempts.find((a) => a.status === 'fulfilled')
if (winner?.status === 'fulfilled') {
  check('je Stundensatz eine Position', winner.value.items.length, 2)
  check('beide Stundensätze bleiben erhalten', winner.value.subtotalCents, 32000)
  check(
    'alle Zeiten gehören zum selben Entwurf',
    await dbRaw.timeEntry.count({
      where: { invoiceItemId: { in: winner.value.items.map((i) => i.id) } },
    }),
    3,
  )
}

check(
  'abgerechnete Stunden sind nicht mehr offen',
  (await timeReport('2024-02-01', '2024-02-29')).unbilledSeconds,
  0,
)
check('Monatsende im Schaltjahr', nextBillingDay('2024-01-31', 1, 31), '2024-02-29')
check('ursprünglicher Tag nach Februar', nextBillingDay('2024-02-29', 1, 31), '2024-03-31')
const plan = await dbRaw.invoicePlan.create({
  data: {
    clientId: client.id,
    description: 'Wartung',
    amountCents: 9900,
    months: 3,
    anchorDay: 31,
    nextOn: '2026-01-31',
  },
})
const run = () => runInvoicePlans(new Date('2026-01-31T12:00Z'))
const runs = await Promise.all([run(), run()])
check('zwei Worker, ein Entwurf', runs[0].created + runs[1].created, 1)
check(
  'Serie bleibt Entwurf',
  await dbRaw.invoice.count({
    where: { intro: 'Serientermin 31.01.2026', status: 'DRAFT', subtotalCents: 9900 },
  }),
  1,
)
const paused = await dbRaw.invoicePlan.update({ where: { id: plan.id }, data: { active: false } })
check('Quartalswechsel', paused.nextOn, '2026-04-30')
check('Pause verhindert Entwurf', (await runInvoicePlans(new Date('2026-05-01'))).created, 0)
await reset()
console.log(`\n${pass} bestanden, ${fail} fehlgeschlagen`)
await dbRaw.$disconnect()
if (fail > 0) process.exit(1)
