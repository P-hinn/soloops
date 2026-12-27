<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { bookingPeriod } from '@/lib/calendar'
import { api } from '@/api'
import { useLiveRefresh } from '@/lib/live'
import { useTimer } from '@/stores/timer'
import { formatDuration, formatMoney } from '@soloops/shared'
import PageHeader from '@/components/PageHeader.vue'
import StatCard from '@/components/StatCard.vue'
import TimerControl from '@/components/TimerControl.vue'
import ActivityBand from '@/components/ActivityBand.vue'
import { ask } from '@/dialog'

type Commit = { sha: string; subject: string; url: string; committedAt: string }
type Entry = {
  id: string
  projectId: string
  description: string
  /** What the commits of this window say was done. Never typed by hand. */
  autoSummary: string | null
  enrichedAt: string | null
  startedAt: string
  endedAt: string | null
  durationSec: number
  billable: boolean
  rateCents: number | null
  invoiceItemId: string | null
  project: { id: string; key: string; name: string; color: string }
  /** Absent when the entry was fetched without them. */
  commits?: Commit[]
}
type Project = { id: string; key: string; name: string }
type Report = {
  from: string
  to: string
  entryCount: number
  unbilledSeconds: number
  totalSeconds: number
  totalValueCents: number
  rows: {
    projectId: string
    projectKey: string
    projectName: string
    clientName: string | null
    hours: number
    valueCents: number
  }[]
}

const timer = useTimer()
const entries = ref<Entry[]>([])
const projects = ref<Project[]>([])
const report = ref<Report | null>(null)

const initial = bookingPeriod('month')
const from = ref(initial.from)
const to = ref(initial.to)
const presets = { today: 'Heute', week: 'Diese Woche', month: 'Dieser Monat', previous: 'Vormonat' }

function chosen(key: keyof typeof presets) {
  const period = bookingPeriod(key)
  return from.value === period.from && to.value === period.to
}
function selectPeriod(key: keyof typeof presets) {
  const period = bookingPeriod(key)
  from.value = period.from
  to.value = period.to
  void load()
}

const manual = ref({ projectId: '', description: '', startedAt: '', endedAt: '', billable: true })
const showManual = ref(false)

/**
 * A running entry carries no duration yet — the server only writes it on stop.
 * For that one row the stopwatch supplies the value, so the page ticks along.
 */
const durationOf = (e: Entry) =>
  !e.endedAt && timer.running?.id === e.id ? timer.elapsedSec : e.durationSec

const running = computed(() => entries.value.find((e) => !e.endedAt))
const entryCount = computed(() => (report.value?.entryCount ?? 0) + (running.value ? 1 : 0))
const unbilledSec = computed(
  () =>
    (report.value?.unbilledSeconds ?? 0) +
    (running.value?.billable ? durationOf(running.value) : 0),
)

let requestId = 0
const rangeError = ref('')
async function load() {
  const id = ++requestId
  const range = { from: from.value, to: to.value }
  rangeError.value =
    !range.from || !range.to
      ? 'Bitte beide Daten wählen.'
      : range.from > range.to
        ? 'Das Enddatum liegt vor dem Startdatum.'
        : ''
  if (report.value?.from !== range.from || report.value?.to !== range.to) {
    entries.value = []
    report.value = null
  }
  if (rangeError.value) return
  try {
    const [rows, summary] = await Promise.all([
      api.get<Entry[]>('/api/time', range),
      api.get<Report>('/api/time/report', range),
    ])
    if (id !== requestId) return
    entries.value = rows
    report.value = summary
  } catch {
    if (id !== requestId) return
    rangeError.value = 'Zeiten konnten nicht geladen werden.'
    return
  }
  // A timer started in another window or in the macOS app belongs here too.
  await timer.refresh()
}

// The page stays current on its own: the running entry grows, and what is
// booked elsewhere shows up without a reload.
useLiveRefresh(load)

async function addManual() {
  await api.post('/api/time', {
    projectId: manual.value.projectId,
    description: manual.value.description,
    startedAt: new Date(manual.value.startedAt).toISOString(),
    endedAt: new Date(manual.value.endedAt).toISOString(),
    billable: manual.value.billable,
  })
  showManual.value = false
  manual.value = { projectId: '', description: '', startedAt: '', endedAt: '', billable: true }
  await load()
}

/**
 * Fetch the commits and give every finished entry its text.
 *
 * Happens on a beat in the worker as well; the button is for the moment
 * right after a push, when waiting ten minutes to see the line is the one
 * thing nobody wants to do.
 */
const enriching = ref(false)
async function enrich() {
  enriching.value = true
  try {
    await api.post('/api/time/enrich-pending', {})
    await load()
  } finally {
    enriching.value = false
  }
}

async function remove(entry: Entry) {
  if (!(await ask('Eintrag löschen?'))) return
  await api.del(`/api/time/${entry.id}`)
  await load()
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
const date = (iso: string) => new Date(iso).toLocaleDateString('de-DE')

onMounted(async () => {
  projects.value = await api.get<Project[]>('/api/projects')
  await load()
})
</script>

<template>
  <div>
    <PageHeader title="Zeiten" subtitle="Stoppuhr, Nachträge und Auswertung">
      <template #actions>
        <button class="btn-ghost" :disabled="enriching" @click="enrich">
          {{ enriching ? 'liest Commits …' : 'Commits zuordnen' }}
        </button>
        <button class="btn-ghost" @click="showManual = !showManual">
          {{ showManual ? 'Nachtrag schließen' : 'Zeit nachtragen' }}
        </button>
      </template>
    </PageHeader>

    <!-- The stopwatch belongs here, not in a project row. -->
    <TimerControl class="mb-6" :projects="projects" :recent="entries" @changed="load" />

    <form v-if="showManual" class="card mb-4 grid gap-3 md:grid-cols-5" @submit.prevent="addManual">
      <div>
        <label class="label">Projekt</label>
        <select v-model="manual.projectId" class="input" required>
          <option value="" disabled>wählen …</option>
          <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.key }}</option>
        </select>
      </div>
      <div class="md:col-span-2">
        <label class="label">Beschreibung</label>
        <input v-model="manual.description" class="input" />
      </div>
      <div>
        <label class="label">Von</label>
        <input v-model="manual.startedAt" type="datetime-local" class="input" required />
      </div>
      <div>
        <label class="label">Bis</label>
        <input v-model="manual.endedAt" type="datetime-local" class="input" required />
      </div>
      <div class="md:col-span-5 flex items-center gap-3">
        <label class="flex items-center gap-2 text-sm">
          <input v-model="manual.billable" type="checkbox" class="accent-ink" /> abrechenbar
        </label>
        <button class="btn-primary">Eintragen</button>
      </div>
    </form>

    <div data-tour="periods" class="mb-4 flex flex-wrap items-end gap-3">
      <div>
        <label for="time-from" class="label">Von</label>
        <input id="time-from" v-model="from" type="date" class="input" @change="load" />
      </div>
      <div>
        <label for="time-to" class="label">Bis</label>
        <input id="time-to" v-model="to" type="date" class="input" @change="load" />
      </div>
      <div
        role="group"
        aria-label="Zeitraum"
        class="flex flex-wrap gap-1 rounded-xl border border-line bg-raised p-1"
      >
        <button
          v-for="(label, key) in presets"
          :key="key"
          class="rounded-lg px-3 py-1.5 text-sm"
          :aria-pressed="chosen(key)"
          :class="chosen(key) ? 'bg-ink text-paper' : 'text-soft hover:bg-paper-2'"
          @click="selectPeriod(key)"
        >
          {{ label }}
        </button>
      </div>
    </div>
    <p v-if="rangeError" role="alert" class="mb-4 text-sm text-bad">{{ rangeError }}</p>

    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Zeitraum gesamt" :value="formatDuration(report?.totalSeconds ?? 0) + ' h'" />
      <StatCard label="Gegenwert" :value="formatMoney(report?.totalValueCents ?? 0)" />
      <StatCard label="Nicht abgerechnet" :value="formatDuration(unbilledSec) + ' h'" tone="warn" />
      <StatCard label="Einträge" :value="String(entryCount)" />
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div class="min-w-0 overflow-x-auto rounded-xl border border-line bg-raised">
        <p v-if="entryCount > entries.length" class="my-3 text-sm text-muted">
          Die Liste zeigt die letzten {{ entries.length }} von {{ entryCount }} Einträgen. Die
          Summen gelten für den gesamten Zeitraum.
        </p>
        <table class="table">
          <thead>
            <tr>
              <th>Datum</th>
              <th>Projekt</th>
              <th>Beschreibung</th>
              <th class="text-right">Dauer</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="e in entries" :key="e.id" class="hover:bg-ink/[0.035]">
              <td class="whitespace-nowrap text-xs text-muted">
                {{ date(e.startedAt) }}
                <span class="block"
                  >{{ time(e.startedAt) }}–{{ e.endedAt ? time(e.endedAt) : '…' }}</span
                >
              </td>
              <td>
                <span
                  class="badge"
                  :style="{ background: e.project.color + '22', color: e.project.color }"
                >
                  {{ e.project.key }}
                </span>
              </td>
              <td>
                <!-- Typed text first; without one the commits of that window
                     speak, which is also what the invoice would use. -->
                <span v-if="e.description">{{ e.description }}</span>
                <span v-else-if="e.autoSummary" class="text-soft">{{ e.autoSummary }}</span>
                <span v-else>—</span>
                <span
                  v-if="e.commits?.length"
                  class="ml-1 badge badge-blue"
                  :title="(e.commits ?? []).map((c) => c.subject).join('\n')"
                >
                  {{ e.commits!.length }} Commit{{ e.commits!.length === 1 ? '' : 's' }}
                </span>
                <span v-if="e.invoiceItemId" class="ml-1 badge bg-paper-2 text-muted"
                  >fakturiert</span
                >
                <span v-else-if="!e.billable" class="ml-1 badge bg-paper-2 text-muted"
                  >nicht abrechenbar</span
                >
              </td>
              <td class="text-right tabular-nums">{{ formatDuration(durationOf(e)) }}</td>
              <td class="text-right">
                <button
                  v-if="!e.invoiceItemId"
                  class="text-xs text-bad hover:underline"
                  @click="remove(e)"
                >
                  ✕
                </button>
              </td>
            </tr>
            <tr v-if="!entries.length">
              <td colspan="5" class="py-8 text-center text-muted">Keine Einträge im Zeitraum.</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="card">
        <h2 class="eyebrow mb-3">Nach Projekt</h2>
        <ul class="space-y-2 text-sm">
          <li v-for="r in report?.rows ?? []" :key="r.projectId">
            <div class="flex items-baseline justify-between">
              <span class="font-mono text-xs text-muted">{{ r.projectKey }}</span>
              <span class="tabular-nums">{{ r.hours }} h</span>
            </div>
            <div class="flex items-baseline justify-between text-xs text-muted">
              <span class="truncate">{{ r.clientName ?? 'intern' }}</span>
              <span>{{ formatMoney(r.valueCents) }}</span>
            </div>
          </li>
        </ul>
      </div>
    </div>

    <!-- What the machine picked up along the way. No mapping to projects
         yet — that is the next step. -->
    <ActivityBand class="mt-10" />
  </div>
</template>
