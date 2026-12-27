<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '@/api'
import { formatDuration, formatMoney } from '@soloops/shared'
import {
  addDays,
  allDayCoversDay,
  fmtTime,
  fmtWeekday,
  isToday,
  isWeekend,
  startOfDay,
} from '@/lib/calendar'
import PageHeader from '@/components/PageHeader.vue'
import StatCard from '@/components/StatCard.vue'
import QuickBar from '@/components/QuickBar.vue'
import OnboardingChecklist from '@/components/OnboardingChecklist.vue'
import { useLiveRefresh } from '@/lib/live'
import { useOnboarding } from '@/stores/onboarding'

type EventLite = {
  id: string
  title: string
  startsAt: string
  endsAt: string
  allDay: boolean
  project?: { key: string; color: string } | null
}

type Dashboard = {
  today: { events: EventLite[] }
  weekEvents: EventLite[]
  upcomingMeetings: {
    id: string
    title: string
    startsAt: string
    client?: { name: string } | null
  }[]
  time: { weekSec: number; monthSec: number; unbilledSec: number; unbilledCents: number }
  money: {
    openCents: number
    openCount: number
    overdue: { id: string; number: string; client: string; totalCents: number; daysLate: number }[]
  }
  sales: {
    openCount: number
    openValueCents: number
    weightedCents: number
    stale: { id: string; title: string; days: number }[]
    followUps: {
      due: { id: string; title: string; followUpNote: string | null; days: number }[]
      next: { id: string; title: string; followUpOn: string }[]
    }
  }
  ops: {
    monitorsDown: { id: string; friendlyName: string }[]
    failedRuns: { id: string; branch: string; url: string | null; repo: { slug: string } }[]
  }
  openActionCount: number
  openActions: {
    id: string
    title: string
    dueOn: string | null
    project?: { key: string } | null
  }[]
  activeProjects: number
}

const data = ref<Dashboard | null>(null)
const loading = ref(true)
const error = ref('')
const onboarding = useOnboarding()

function refreshCapture() {
  void load()
}
onMounted(() => window.addEventListener('soloops:created', refreshCapture))
onUnmounted(() => window.removeEventListener('soloops:created', refreshCapture))

async function load() {
  try {
    data.value = await api.get<Dashboard>('/api/dashboard')
    error.value = ''
  } catch {
    error.value = 'Die Übersicht konnte nicht aktualisiert werden.'
  } finally {
    loading.value = false
  }
}
async function afterCreation() {
  await load()
  if (onboarding.loaded) await onboarding.load()
}
onMounted(load)
useLiveRefresh(load, 60000)

const priority = computed(() => {
  const d = data.value
  if (d?.ops.monitorsDown.length) return { path: '/ops', label: 'Status prüfen' }
  if (d?.money.overdue.length) return { path: '/invoices', label: 'Rechnungen prüfen' }
  if (d?.sales.followUps.due.length) return { path: '/leads', label: 'Leads öffnen' }
  if (d?.time.unbilledCents) return { path: '/invoices?new=1', label: 'Abrechnen' }
  return { path: '/calendar', label: 'Tag planen' }
})

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })

/** One sentence at the top: what really matters today, most urgent first. */
const headline = computed(() => {
  const d = data.value
  if (!d) return ''
  if (d.ops.monitorsDown.length)
    return d.ops.monitorsDown.length === 1
      ? 'Ein Dienst ist ausgefallen.'
      : `${d.ops.monitorsDown.length} Dienste sind ausgefallen.`
  if (d.money.overdue.length)
    return d.money.overdue.length === 1
      ? 'Eine Rechnung ist überfällig.'
      : `${d.money.overdue.length} Rechnungen sind überfällig.`
  if (d.sales.followUps.due.length)
    return d.sales.followUps.due.length === 1
      ? 'Eine Wiedervorlage ist fällig.'
      : `${d.sales.followUps.due.length} Wiedervorlagen sind fällig.`
  if (d.time.unbilledCents > 0) return `${formatMoney(d.time.unbilledCents)} noch abzurechnen.`
  if (d.today.events.length)
    return d.today.events.length === 1
      ? 'Heute steht ein Termin an.'
      : `${d.today.events.length} Termine stehen heute an.`
  return 'Nichts brennt.'
})

const allGreen = computed(
  () => !data.value?.ops.monitorsDown.length && !data.value?.ops.failedRuns.length,
)

/** The next seven days as columns — the calendar in miniature. */
const week = computed(() => {
  const start = startOfDay(new Date())
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i)
    const from = date.getTime()
    const to = addDays(date, 1).getTime()
    const events = (data.value?.weekEvents ?? []).filter((e) => {
      // All-day items are calendar days, not instants — otherwise every one
      // of them spills two hours into the next day at UTC+2.
      if (e.allDay) return allDayCoversDay(new Date(e.startsAt), new Date(e.endsAt), date)
      const s = new Date(e.startsAt).getTime()
      const en = new Date(e.endsAt).getTime()
      return s < to && en > from
    })
    return { date, events }
  })
})
</script>

<template>
  <div>
    <PageHeader
      title="Dashboard"
      :subtitle="
        new Date().toLocaleDateString('de-DE', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      "
    >
      <template #actions>
        <RouterLink to="/projects" class="btn-ghost">{{
          data?.activeProjects === 1
            ? '1 aktives Projekt'
            : (data?.activeProjects ?? 0) + ' aktive Projekte'
        }}</RouterLink>
        <RouterLink to="/time" class="btn-primary">Zeiten erfassen</RouterLink>
      </template>
    </PageHeader>
    <OnboardingChecklist class="mb-5" />
    <p v-if="loading" role="status" class="text-sm text-muted">Übersicht wird geladen …</p>
    <p v-if="error" role="alert" class="card mb-4 text-sm">
      {{ error }} <button class="btn-xs" @click="load">Erneut versuchen</button>
    </p>
    <template v-if="data">
      <section data-tour="focus" class="mb-4">
        <RouterLink
          :to="priority.path"
          class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ink px-5 py-4 text-paper"
        >
          <div class="flex items-center gap-3">
            <span class="size-2.5 shrink-0 rounded-full bg-acid" />
            <h2 class="text-lg tracking-tight sm:text-xl">{{ headline }}</h2>
          </div>
          <span class="text-sm font-medium text-acid">{{ priority.label }} ↗</span>
        </RouterLink>
        <div class="grid gap-4 lg:grid-cols-2">
          <section class="min-w-0 rounded-xl border border-line bg-raised px-5 py-4">
            <div class="mb-2 flex items-center justify-between gap-2">
              <h2 class="text-lg">
                Heute <span class="ml-1 text-sm text-muted">{{ data.today.events.length }}</span>
              </h2>
              <RouterLink class="text-sm text-blue hover:underline" to="/calendar"
                >Kalender ↗</RouterLink
              >
            </div>
            <ul
              v-if="data.today.events.length"
              class="max-h-48 divide-y divide-line overflow-y-auto"
            >
              <li v-for="e in data.today.events" :key="e.id">
                <RouterLink
                  :to="{ path: '/calendar', query: { event: e.id } }"
                  class="flex items-center gap-3 py-3 text-sm hover:text-blue"
                >
                  <span class="w-16 shrink-0 text-xs tabular-nums text-soft">{{
                    e.allDay ? 'Ganztägig' : fmtTime(new Date(e.startsAt))
                  }}</span>
                  <span
                    class="h-5 w-1 shrink-0 rounded-full"
                    :style="{ background: e.project?.color ?? 'var(--color-blue)' }"
                  />
                  <span class="truncate">{{ e.title }}</span
                  ><span v-if="e.project" class="badge ml-auto">{{ e.project.key }}</span>
                </RouterLink>
              </li>
            </ul>
            <p v-else class="py-4 text-sm text-muted">Heute sind keine Termine geplant.</p>
          </section>
          <section class="min-w-0 rounded-xl border border-line bg-raised px-5 py-4">
            <div class="mb-2 flex items-center justify-between gap-2">
              <h2 class="text-lg">
                Offene Aufgaben
                <span class="ml-1 text-sm text-muted">{{
                  data.openActionCount ?? data.openActions.length
                }}</span>
              </h2>
              <RouterLink class="text-sm text-blue hover:underline" to="/tasks"
                >Alle ansehen ↗</RouterLink
              >
            </div>
            <ul
              v-if="data.openActions.length"
              class="max-h-48 divide-y divide-line overflow-y-auto"
            >
              <li v-for="task in data.openActions" :key="task.id">
                <RouterLink
                  :to="{ path: '/tasks', query: { task: task.id } }"
                  class="flex items-center gap-2 py-3 text-sm hover:text-blue"
                >
                  <span class="min-w-0 flex-1 truncate">{{ task.title }}</span>
                  <span v-if="task.project" class="badge">{{ task.project.key }}</span>
                  <span v-if="task.dueOn" class="shrink-0 text-xs text-soft">{{
                    day(task.dueOn)
                  }}</span>
                </RouterLink>
              </li>
            </ul>
            <p v-else class="py-4 text-sm text-muted">Alle Aufgaben erledigt.</p>
          </section>
        </div>
      </section>
      <QuickBar class="mb-5" @created="afterCreation" />
      <div class="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Diese Woche" :value="formatDuration(data.time.weekSec) + ' h'" />
        <StatCard label="Diesen Monat" :value="formatDuration(data.time.monthSec) + ' h'" />
        <StatCard
          label="Nicht abgerechnet"
          :value="formatMoney(data.time.unbilledCents)"
          :hint="formatDuration(data.time.unbilledSec) + ' h offen'"
          :tone="data.time.unbilledCents > 0 ? 'warn' : 'default'"
        />
        <StatCard
          label="Offene Rechnungen"
          :value="formatMoney(data.money.openCents)"
          :hint="`${data.money.openCount} Stück`"
          :tone="data.money.overdue.length ? 'bad' : 'default'"
        />
      </div>

      <RouterLink
        v-if="data.sales.openCount"
        to="/leads"
        class="mt-4 flex flex-wrap items-baseline gap-x-5 gap-y-2 rounded-xl border border-line bg-raised px-5 py-3 text-sm hover:border-line-strong"
      >
        <span class="eyebrow-muted">Vertrieb</span>
        <span>
          <strong class="font-display tabular-nums">{{ data.sales.openCount }}</strong>
          {{ data.sales.openCount === 1 ? 'offene Chance' : 'offene Chancen' }}
        </span>
        <span>
          <strong class="font-display tabular-nums">
            {{ formatMoney(data.sales.openValueCents) }}
          </strong>
          Volumen
        </span>
        <span>
          gewichtet
          <strong class="font-display tabular-nums">
            {{ formatMoney(data.sales.weightedCents) }}
          </strong>
        </span>
        <span v-if="data.sales.stale.length" class="text-warn">
          {{ data.sales.stale.length }} liegen über zwei Wochen still
        </span>
      </RouterLink>

      <!-- Follow-ups: the only thing on this page with a deadline you set
           yourself — so it gets its own line, not a footnote. -->
      <div
        v-if="data.sales.followUps.due.length"
        class="mt-4 border-l-2 border-bad bg-paper-2 px-4 py-3"
      >
        <div class="eyebrow-muted mb-2">Wiedervorlage fällig</div>
        <ul class="space-y-1.5 text-sm">
          <li v-for="f in data.sales.followUps.due" :key="f.id">
            <RouterLink :to="`/leads/${f.id}`" class="hover:text-ink">
              <span class="font-medium">{{ f.title }}</span>
              <span class="tabular-nums text-bad">
                · {{ f.days < 0 ? -f.days + ' T über' : 'heute' }}
              </span>
              <span v-if="f.followUpNote" class="text-muted"> · {{ f.followUpNote }}</span>
            </RouterLink>
          </li>
        </ul>
      </div>
      <p
        v-else-if="data.sales.followUps.next.length"
        class="mt-4 border-t border-line pt-3 text-sm text-muted"
      >
        Nächste Wiedervorlage:
        <RouterLink
          :to="`/leads/${data.sales.followUps.next[0]!.id}`"
          class="text-soft hover:text-ink"
        >
          {{ data.sales.followUps.next[0]!.title }}
        </RouterLink>
        am
        <span class="tabular-nums">{{ day(data.sales.followUps.next[0]!.followUpOn) }}</span>
      </p>

      <!-- ================================================================= -->
      <!-- The next seven days — the calendar in miniature                    -->
      <!-- ================================================================= -->
      <section class="mt-7">
        <div class="mb-3 flex items-baseline justify-between">
          <h2 class="eyebrow">Nächste sieben Tage</h2>
          <RouterLink to="/calendar" class="text-xs text-muted hover:text-blue">
            Kalender öffnen ↗
          </RouterLink>
        </div>

        <div class="tile-grid grid-cols-[repeat(7,minmax(96px,1fr))] overflow-x-auto rounded-xl">
          <div
            v-for="col in week"
            :key="col.date.toISOString()"
            class="min-h-28 bg-raised p-2.5"
            :class="[
              isToday(col.date) ? '!bg-acid/30' : '',
              !isToday(col.date) && isWeekend(col.date) ? '!bg-shell/50' : '',
            ]"
          >
            <div class="mb-2 flex items-baseline gap-1.5 border-b border-line pb-1.5">
              <span class="text-[10px] font-bold uppercase tracking-[0.1em] text-muted">
                {{ fmtWeekday(col.date) }}
              </span>
              <span
                class="font-display text-sm font-semibold tabular-nums"
                :class="isToday(col.date) ? 'text-ink' : 'text-soft'"
              >
                {{ col.date.getDate() }}
              </span>
              <span
                v-if="col.events.length"
                class="ml-auto font-display text-[10px] tabular-nums text-muted"
              >
                {{ col.events.length }}
              </span>
            </div>

            <ul class="space-y-1.5">
              <li
                v-for="e in col.events.slice(0, 5)"
                :key="e.id"
                class="border-l-2 pl-1.5 text-[11px] leading-tight"
                :style="{ borderColor: e.project?.color ?? 'var(--color-blue)' }"
              >
                <span v-if="!e.allDay" class="block font-display tabular-nums text-muted">
                  {{ fmtTime(new Date(e.startsAt)) }}
                </span>
                <span class="line-clamp-2 font-medium">{{ e.title }}</span>
              </li>
            </ul>
            <div v-if="col.events.length > 5" class="mt-1.5 text-[10px] text-muted">
              +{{ col.events.length - 5 }} weitere
            </div>
            <p v-if="!col.events.length" class="text-[11px] text-muted/60">frei</p>
          </div>
        </div>
      </section>

      <!-- ================================================================= -->
      <!-- Money, operations, action items                                    -->
      <!-- ================================================================= -->
      <div class="mt-5 grid gap-4 lg:grid-cols-3">
        <section class="card min-w-0">
          <h2 class="eyebrow mb-4">Geld</h2>

          <div v-if="data.money.overdue.length">
            <h3 class="eyebrow-muted mb-2 !text-bad">Überfällig</h3>
            <ul class="space-y-2">
              <li v-for="i in data.money.overdue" :key="i.id" class="text-sm">
                <RouterLink :to="`/invoices/${i.id}`" class="group flex items-baseline gap-2">
                  <span class="font-display text-xs text-muted">{{ i.number }}</span>
                  <span class="min-w-0 flex-1 truncate group-hover:text-blue">{{ i.client }}</span>
                  <span class="font-display tabular-nums text-bad">
                    {{ formatMoney(i.totalCents) }}
                  </span>
                </RouterLink>
                <span class="text-xs text-muted">{{
                  i.daysLate === 0
                    ? 'heute fällig'
                    : i.daysLate === 1
                      ? 'seit einem Tag'
                      : 'seit ' + i.daysLate + ' Tagen'
                }}</span>
              </li>
            </ul>
          </div>
          <p v-else class="text-sm text-muted">Nichts überfällig.</p>

          <div v-if="data.time.unbilledCents > 0" class="mt-6 border-t border-line pt-4">
            <div class="eyebrow-muted mb-1">Bereit zur Rechnung</div>
            <div class="font-display text-2xl font-semibold tabular-nums">
              {{ formatMoney(data.time.unbilledCents) }}
            </div>
            <RouterLink to="/invoices?new=1" class="btn-acid mt-3">
              <span>Rechnung erstellen</span><span aria-hidden="true">↗</span>
            </RouterLink>
          </div>
        </section>

        <section class="card min-w-0">
          <h2 class="eyebrow mb-4">Betrieb</h2>

          <template v-if="!allGreen">
            <div v-if="data.ops.monitorsDown.length" class="mb-4">
              <h3 class="eyebrow-muted mb-2 !text-bad">Down</h3>
              <ul class="space-y-1 text-sm">
                <li v-for="m in data.ops.monitorsDown" :key="m.id" class="truncate">
                  {{ m.friendlyName }}
                </li>
              </ul>
            </div>
            <div v-if="data.ops.failedRuns.length">
              <h3 class="eyebrow-muted mb-2 !text-warn">Pipelines rot</h3>
              <ul class="space-y-1 text-sm">
                <li v-for="r in data.ops.failedRuns" :key="r.id" class="truncate">
                  <a :href="r.url ?? '#'" target="_blank" class="hover:text-blue">
                    {{ r.repo.slug }} · {{ r.branch }}
                  </a>
                </li>
              </ul>
            </div>
          </template>

          <div v-else class="flex items-start gap-2 text-sm">
            <span class="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-acid ring-2 ring-ink/15" />
            <span class="text-soft">Alle Dienste laufen, alle Pipelines grün.</span>
          </div>
        </section>

        <section class="card min-w-0">
          <h2 class="eyebrow mb-4">Nächste Meetings</h2>
          <p v-if="!data.upcomingMeetings.length" class="text-sm text-muted">
            Keine Meetings geplant.
          </p>
          <template v-if="data.upcomingMeetings.length">
            <ul class="space-y-1.5">
              <li v-for="m in data.upcomingMeetings" :key="m.id" class="text-sm">
                <RouterLink :to="`/meetings/${m.id}`" class="hover:text-blue">
                  <span class="font-display text-xs tabular-nums text-muted">
                    {{ day(m.startsAt) }}
                  </span>
                  {{ m.title }}
                </RouterLink>
              </li>
            </ul>
          </template>
        </section>
      </div>
    </template>
  </div>
</template>
