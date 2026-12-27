<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  agentLabels,
  providerNames,
  type AgentProvider,
  type AgentOverview,
  type RunDetail,
  type RunState,
} from '@soloops/shared'
import { api } from '@/api'
import type { Task } from '@/lib/tasks'
import SettingsForm from '@/components/SettingsForm.vue'
import AgentMap from '@/components/agents/AgentMap.vue'
import AgentCreate from '@/components/agents/AgentCreate.vue'
import AgentDetail from '@/components/agents/AgentDetail.vue'
const route = useRoute()
const router = useRouter()
const info = ref<AgentOverview>()
const detail = ref<RunDetail>()
const task = ref<Task>()
const project = computed(() => (typeof route.query.project === 'string' ? route.query.project : ''))
const taskId = computed(() => (typeof route.query.task === 'string' ? route.query.task : ''))
const state = ref<RunState | ''>('')
const search = ref('')
const take = ref(50)
const error = ref('')
const composer = ref(false)
const initial = ref<AgentProvider>()
const settings = ref<HTMLElement>()
const setup = ref(false)
const selection = ref('')
const stats = computed(() => {
  const c = info.value?.counts ?? {}
  return [
    { label: 'Alle Aufträge', key: '', count: Object.values(c).reduce((a, b) => a + b, 0) },
    ...(['QUEUED', 'RUNNING', 'REVIEW', 'HANDOFF', 'FAILED'] as const).map((key) => ({
      label: agentLabels[key],
      key,
      count: c[key] ?? 0,
    })),
  ] as const
})
function projectName(id: string | null) {
  return info.value?.projects.find((p) => p.id === id)?.name
}
function time(s: string) {
  return new Date(s).toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}
function compose(p?: AgentProvider) {
  initial.value = p
  composer.value = true
}
async function configure() {
  setup.value = !setup.value
  await nextTick()
  settings.value?.scrollIntoView({ block: 'start' })
}
async function filterProject(id: string) {
  await router.replace({ path: '/agents', query: { project: id || undefined } })
}
async function created(id: string, projectId: string) {
  composer.value = false
  search.value = ''
  state.value = ''
  if (projectId !== project.value) await filterProject(projectId)
  inspect(id)
}
function resetFilters() {
  state.value = ''
  search.value = ''
}
function loadMore() {
  take.value += 50
  void refresh()
}
function inspect(id: string) {
  selection.value = id
  detail.value = undefined
  void refresh()
}
let version = 0
let timeout: ReturnType<typeof setTimeout>
async function refresh(autoCompose = false) {
  const current = ++version
  clearTimeout(timeout)
  try {
    const [overview, run, ticket] = await Promise.all([
      api.get<AgentOverview>('/api/agents', {
        projectId: project.value,
        taskId: taskId.value,
        state: state.value,
        q: search.value,
        take: take.value,
      }),
      selection.value
        ? api.get<RunDetail>('/api/agents/' + encodeURIComponent(selection.value))
        : undefined,
      taskId.value
        ? api.get<Task>('/api/action-items/' + encodeURIComponent(taskId.value))
        : undefined,
    ])
    if (version !== current) return
    info.value = overview
    detail.value = run
    task.value = ticket
    error.value = ''
    if (autoCompose && ticket && !ticket.done && !overview.runs.length) compose()
  } catch (e) {
    if (version === current) {
      error.value = (e as Error).message
      selection.value = ''
      detail.value = undefined
    }
  } finally {
    if (version === current) timeout = setTimeout(() => void refresh(), 6000)
  }
}
watch(
  [project, taskId],
  () => {
    selection.value = ''
    detail.value = undefined
    task.value = undefined
    state.value = ''
    search.value = ''
    take.value = 50
    void refresh(true)
  },
  { immediate: true },
)
watch([search, state], () => {
  ++version
  clearTimeout(timeout)
  take.value = 50
  timeout = setTimeout(() => void refresh(), 180)
})
onUnmounted(() => {
  ++version
  clearTimeout(timeout)
})
</script>
<template>
  <div class="space-y-5">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p class="eyebrow mb-2">Agenten & Systeme</p>
        <h1 class="display-xl">Schaltzentrale</h1>
      </div>
      <div v-if="info" class="flex flex-wrap items-center gap-2">
        <select
          aria-label="Projekt filtern"
          class="input !w-auto max-w-[220px]"
          :value="project"
          @change="filterProject(($event.target as HTMLSelectElement).value)"
        >
          <option value="">Alle Projekte</option>
          <option v-for="p in info.projects" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <button class="btn-acid" :disabled="task?.done" @click="compose()">+ Neuer Auftrag</button>
      </div>
    </header>
    <p v-if="error" role="alert" class="text-bad">
      {{ error }} <button class="btn-xs" @click="refresh()">Neu laden</button>
    </p>
    <template v-if="info">
      <div v-if="task" class="flex flex-wrap items-center gap-2 bg-paper-2 p-3 text-sm">
        Ticket · {{ task.title }}
        <button class="btn-xs ml-auto" @click="filterProject(project)">Filter entfernen ×</button>
      </div>
      <div class="grid grid-cols-3 gap-y-3 border-y border-line-strong py-4 lg:grid-cols-6">
        <button
          v-for="s in stats"
          :key="s.key"
          class="stat"
          :aria-pressed="state === s.key"
          @click="state = s.key"
        >
          <span class="eyebrow-muted">{{ s.label }}</span>
          <b
            class="display-lg tabular-nums"
            :class="{ 'text-bad': s.key === 'FAILED' && s.count }"
            >{{ s.count }}</b
          >
        </button>
      </div>
      <AgentMap :info="info" :project="project" @compose="compose" @settings="configure" />
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-soft">
        <span
          ><i class="pulse" :class="{ up: info.infra.worker && !error }" />{{
            error ? 'Daten veraltet' : info.infra.worker ? 'Worker aktiv' : 'Kein Worker-Signal'
          }}
          · Aktualisierung alle 6 s</span
        >
        <button class="hover:underline" :aria-expanded="setup" @click="configure">
          {{ setup ? 'Einrichtung schließen ↑' : 'Anbieter einrichten →' }}
        </button>
      </div>
      <div v-if="setup" ref="settings" class="border border-line bg-raised p-5 space-y-3">
        <p class="text-sm">
          Textaufträge verwenden API-Schlüssel. Prüfe vor dem Start Guthaben und Kosten beim
          Anbieter. Für Claude Code braucht der Server eine Routine in
          <code>SOLOOPS_CODE_ROUTINES</code>.
          {{ project ? 'Projekt-ID ' + project : 'Wähle ein Projekt, um seine ID zu sehen.' }}
        </p>
        <SettingsForm
          group="keys."
          title="Dienstschlüssel & Modelle"
          :columns="2"
          @saved="refresh()"
        />
      </div>
      <section>
        <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h2 class="display-lg">Aufträge</h2>
          <div class="flex flex-wrap items-center gap-2">
            <input
              v-model="search"
              class="input !w-auto max-w-full"
              type="search"
              placeholder="Titel suchen …"
              aria-label="Auftrag suchen"
              maxlength="160"
            />
            <select v-model="state" class="input !w-auto" aria-label="Nach Status filtern">
              <option value="">Alle Status</option>
              <option v-for="(label, key) in agentLabels" :key="key" :value="key">
                {{ label }}
              </option>
            </select>
          </div>
        </div>
        <div v-if="info.runs.length" class="border-t border-line-strong">
          <button v-for="r in info.runs" :key="r.id" class="record" @click="inspect(r.id)">
            <span class="min-w-0"
              ><b class="block truncate">{{ r.title }}</b
              ><small class="text-muted"
                >{{ projectName(r.projectId) || 'Ohne Projekt'
                }}{{ r.taskId ? ' · Ticket' : '' }}</small
              ></span
            >
            <span class="text-xs text-soft">{{
              r.plan.map((k) => providerNames[k]).join(' → ')
            }}</span>
            <span
              class="badge justify-self-start"
              :class="{
                'badge-good': r.state === 'ACCEPTED',
                'badge-blue': r.state === 'RUNNING',
                'badge-acid': r.state === 'REVIEW',
                'badge-warn': r.state === 'HANDOFF',
                'badge-bad': r.state === 'FAILED',
              }"
              >{{ agentLabels[r.state] }}</span
            >
            <time class="text-xs text-muted tabular-nums">{{ time(r.updatedAt) }}</time
            ><span aria-hidden="true" class="hidden lg:block">→</span>
          </button>
        </div>
        <div
          v-else
          class="border border-dashed border-line-strong py-8 text-center text-sm text-soft"
        >
          <template v-if="search || state"
            >Keine Treffer.
            <button class="underline" @click="resetFilters">Filter löschen</button></template
          >
          <template v-else
            ><p class="mb-3">
              Hier siehst du die einzelnen Anfragen, Antworten und Prüfergebnisse deiner Aufträge.
            </p>
            <button class="btn-primary" :disabled="task?.done" @click="compose()">
              Ersten Auftrag anlegen
            </button></template
          >
        </div>
        <button v-if="info.more && take < 500" class="btn-ghost mt-3" @click="loadMore">
          Mehr anzeigen
        </button>
        <p v-if="info.more && take === 500" class="text-sm">
          Die neuesten 500 Treffer. Bitte die Suche eingrenzen.
        </p>
      </section>
      <AgentCreate
        v-if="composer"
        :info="info"
        :project="project"
        :initial="initial"
        :task="task"
        @close="composer = false"
        @created="created"
      />
      <AgentDetail
        v-if="detail"
        :run="detail"
        :project="projectName(detail.projectId)"
        @close="inspect('')"
        @refresh="refresh()"
      />
    </template>
    <p v-else-if="!error" class="text-sm text-soft">Lade Aufträge und Systeme …</p>
  </div>
</template>
<style scoped>
.stat {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  cursor: pointer;
  border-right: 1px solid var(--color-line-strong);
  padding-left: clamp(10px, 2vw, 32px);
}
.stat:first-child {
  padding-left: 0;
}
.stat:last-child {
  border: 0;
}
.stat[aria-pressed='true'] span,
.stat:hover span {
  color: var(--color-ink);
  text-decoration: underline;
  text-decoration-color: var(--color-blue);
  text-underline-offset: 4px;
  text-decoration-thickness: 2px;
}
.pulse {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 100%;
  margin-right: 6px;
  background: #a56421;
}
.pulse.up {
  background: #298c59;
}
.record {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr) 120px 94px 15px;
  align-items: center;
  text-align: left;
  gap: 10px;
  font-size: 14px;
  width: 100%;
  padding: 12px 6px;
  border-bottom: 1px solid var(--color-line);
  cursor: pointer;
}
.record:hover {
  background: var(--color-raised);
}
@media (max-width: 1023px) {
  .stat:nth-child(4) {
    padding-left: 0;
  }
  .stat:nth-child(3) {
    border: 0;
  }
  .record {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .record span:nth-child(2) {
    grid-row: 2;
  }
  .record time {
    text-align: right;
  }
}
</style>
