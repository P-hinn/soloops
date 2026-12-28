<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  agentLabels,
  providerNames,
  type AgentProvider,
  type AgentOverview,
  type RunDetail,
  type RunState,
} from '@soloops/shared'
import { ApiError, api } from '@/api'
import type { Task } from '@/lib/tasks'
import {
  activeNow,
  ago,
  groupRuns,
  headline,
  inFocus,
  results,
  type Focus,
  type Tone,
} from '@/lib/agentFlow'
import type { LocalSummary } from '@/lib/localAgents'
import AIConnections from '@/components/agents/AIConnections.vue'
import GoalComposer from '@/components/agents/GoalComposer.vue'
import GoalCard from '@/components/agents/GoalCard.vue'
import LocalAgents from '@/components/agents/LocalAgents.vue'
import ResultList from '@/components/agents/ResultList.vue'
import AgentMap from '@/components/agents/AgentMap.vue'
import AgentCreate from '@/components/agents/AgentCreate.vue'
import AgentDetail from '@/components/agents/AgentDetail.vue'
const route = useRoute()
const router = useRouter()
const info = ref<AgentOverview>()
/**
 * The same list without search and status filter. The live strip and the
 * results answer "what is going on", which a search for one title must not
 * empty.
 */
const live = ref<AgentOverview>()
const calls = computed(() => info.value?.providers.reduce((sum, p) => sum + p.calls, 0) ?? 0)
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
const notice = ref('')
const now = ref(Date.now())
const local = ref<LocalSummary>({ known: false, busy: 0, waiting: 0, reason: 'wird geprüft' })
const localPanel = ref<HTMLElement>()
const goalList = ref<HTMLElement>()

const groups = computed(() => groupRuns(info.value?.runs ?? []))
const liveGroups = computed(() => groupRuns(live.value?.runs ?? []))
const active = computed(() => activeNow(live.value?.runs ?? []))
const outcomes = computed(() => results(live.value?.runs ?? [], live.value?.infra.repos ?? []))
/** The inbox: results that wait for approval. */
const pending = computed(() => outcomes.value.filter((r) => r.state !== 'ACCEPTED'))
const count = (...states: RunState[]) =>
  states.reduce((sum, s) => sum + (info.value?.counts[s] ?? 0), 0)

/** Narrows the goal list to what a tile counts. Client-side, on loaded goals. */
const focus = ref<Focus | ''>('')
const shown = computed(() => {
  const key = focus.value
  return key ? groups.value.filter((g) => inFocus(g, key)) : groups.value
})
/** The list a tile narrows sits further down: bring it into view. */
async function pick(key: Focus) {
  focus.value = focus.value === key ? '' : key
  if (!focus.value) return
  await nextTick()
  goalList.value?.scrollIntoView({ block: 'start', behavior: 'smooth' })
}
const tiles = computed(() => [
  {
    key: 'running' as const,
    label: 'Läuft',
    value: count('RUNNING'),
    hint: count('QUEUED') ? count('QUEUED') + ' in der Warteschlange' : 'bei soloops',
  },
  {
    key: 'review' as const,
    label: 'Wartet auf dich',
    value: count('REVIEW', 'HANDOFF'),
    hint: 'prüfen und abnehmen',
  },
  {
    key: 'failed' as const,
    label: 'Blockiert',
    value: count('FAILED'),
    hint: 'Fehler · wiederholen',
  },
])

/** Which cards show their steps. The busy goal opens by itself. */
const toggled = ref(new Map<string, boolean>())
/**
 * The goal that needs a look: running, failed, or waiting for approval.
 * Judged on the unfiltered list, so typing a search opens nothing by itself.
 */
const urgent = computed(() => {
  const rank: Tone[] = ['running', 'failed', 'review', 'waiting']
  for (const tone of rank) {
    const hit = liveGroups.value.find((g) => headline(g).tone === tone)
    if (hit) return hit.id
  }
  return undefined
})
// Once opened for the reader, a card stays open: the goal that was running
// must not fold up in the moment its result arrives and another one takes over.
watch(
  urgent,
  (id) => {
    if (id && !toggled.value.has(id)) toggled.value = new Map(toggled.value).set(id, true)
  },
  { immediate: true },
)
function isOpen(id: string) {
  return (
    toggled.value.get(id) ?? (id === notice.value || id === (urgent.value ?? groups.value[0]?.id))
  )
}
function toggle(id: string) {
  toggled.value = new Map(toggled.value).set(id, !isOpen(id))
}

const how = ref(true)
try {
  how.value = localStorage.getItem('soloops.agents.how') !== 'closed'
} catch {
  // Without storage the explanation simply stays open.
}
function rememberHow(event: Event) {
  how.value = (event.target as HTMLDetailsElement).open
  try {
    localStorage.setItem('soloops.agents.how', how.value ? 'open' : 'closed')
  } catch {
    // Applies to this visit only.
  }
}

function started(id: string) {
  notice.value = id
  selection.value = ''
  detail.value = undefined
  resetFilters()
  void refresh()
}
function projectName(id: string | null | undefined) {
  return info.value?.projects.find((p) => p.id === id)?.name
}
function groupProject(group: (typeof groups.value)[number]) {
  return projectName(group.goal?.projectId ?? group.tickets[0]?.projectId)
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
  // The button that was clicked last sat in the form that just closed.
  clicked = null
  inspect(id)
}
function resetFilters() {
  state.value = ''
  search.value = ''
  focus.value = ''
}
function loadMore() {
  take.value += 50
  void refresh()
}
/**
 * The control that opened the dialog. It gets the focus back on close.
 *
 * Taken from the click, not from `document.activeElement`: Safari, and with it
 * the web view of the Mac app, does not focus a button that is clicked.
 */
let clicked: HTMLElement | null = null
let opener: HTMLElement | null = null
const heading = ref<HTMLElement>()
function remember(event: MouseEvent) {
  clicked = (event.target as HTMLElement | null)?.closest<HTMLElement>('button, a') ?? null
}
/** Back to the opener, or to the top of the page when that control is gone. */
function giveBack() {
  const back = opener
  opener = null
  void nextTick(() => (back?.isConnected ? back : heading.value)?.focus())
}
function inspect(id: string) {
  if (id && !selection.value) opener = clicked
  selection.value = id
  detail.value = undefined
  if (!id) giveBack()
  void refresh()
}
let version = 0
let timeout: ReturnType<typeof setTimeout>
async function refresh() {
  const current = ++version
  clearTimeout(timeout)
  const scope = { projectId: project.value, taskId: taskId.value }
  const opened = selection.value
  try {
    const [overview, all, run, ticket] = await Promise.all([
      api.get<AgentOverview>('/api/agents', {
        ...scope,
        state: state.value,
        q: search.value,
        take: take.value,
      }),
      state.value || search.value
        ? api.get<AgentOverview>('/api/agents', { ...scope, state: '', q: '', take: 50 })
        : undefined,
      // Kept apart from the list: one assignment that cannot be read must
      // not stop the whole page from refreshing.
      opened
        ? api.get<RunDetail>('/api/agents/' + encodeURIComponent(opened)).then(
            (value) => ({ value }),
            (failed: unknown) => ({ failed }),
          )
        : undefined,
      taskId.value
        ? api.get<Task>('/api/action-items/' + encodeURIComponent(taskId.value))
        : undefined,
    ])
    if (version !== current) return
    info.value = overview
    live.value = all ?? overview
    task.value = ticket
    error.value = ''
    if (run && 'failed' in run) {
      const gone = run.failed instanceof ApiError && run.failed.status === 404
      // An assignment that no longer exists closes its dialog. So does one
      // that never opened: there is nothing on screen to keep. An open dialog
      // stays as it is and the next round tries again.
      if (gone || !detail.value) {
        selection.value = ''
        detail.value = undefined
        giveBack()
      }
      if (!gone)
        error.value = 'Auftrag konnte nicht geladen werden: ' + (run.failed as Error).message
    } else detail.value = run?.value
  } catch (e) {
    if (version === current) error.value = (e as Error).message
  } finally {
    now.value = Date.now()
    // A hidden window stops asking. It catches up the moment it is shown.
    if (version === current)
      timeout = setTimeout(() => {
        if (!document.hidden) void refresh()
      }, 6000)
  }
}
const wake = () => {
  if (!document.hidden) void refresh()
}
onMounted(() => document.addEventListener('visibilitychange', wake))
watch(
  [project, taskId],
  () => {
    selection.value = ''
    detail.value = undefined
    task.value = undefined
    state.value = ''
    search.value = ''
    focus.value = ''
    take.value = 50
    notice.value = ''
    // The urgent goal stays latched: if it is still the urgent one after the
    // switch, nothing would open it again.
    toggled.value = new Map(urgent.value ? [[urgent.value, true]] : [])
    void refresh()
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
  document.removeEventListener('visibilitychange', wake)
})
</script>
<template>
  <div class="space-y-8" @click.capture="remember">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p class="eyebrow mb-2">KI-Assistent</p>
        <h1 ref="heading" tabindex="-1" class="display-xl outline-none">Schaltzentrale</h1>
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
        <button class="btn-ghost" :disabled="task?.done" @click="compose()">
          Manuell beauftragen
        </button>
      </div>
    </header>
    <p v-if="error" role="alert" class="text-bad">
      {{ error }} <button class="btn-xs" @click="refresh()">Neu laden</button>
    </p>
    <template v-if="info">
      <section aria-labelledby="now-title" class="space-y-3">
        <div class="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="now-title" class="display-lg">Gerade aktiv</h2>
          <p class="text-xs text-soft">
            <i class="pulse" :class="{ up: info.infra.worker && !error }" />{{
              error ? 'Daten veraltet' : info.infra.worker ? 'Worker aktiv' : 'Kein Worker-Signal'
            }}
            · aktualisiert alle 6 Sekunden
          </p>
        </div>
        <div data-tour="hub-now" class="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <button
            v-for="tile in tiles"
            :key="tile.key"
            type="button"
            class="tile-button"
            :class="{ on: focus === tile.key, [tile.key]: tile.value > 0 }"
            :aria-pressed="focus === tile.key"
            @click="pick(tile.key)"
          >
            <span class="text-xs font-medium text-soft">{{ tile.label }}</span>
            <b class="font-display text-3xl leading-none tabular-nums">{{ tile.value }}</b>
            <small class="text-muted">{{ tile.hint }}</small>
          </button>
          <button
            type="button"
            class="tile-button"
            :class="{ running: local.busy > 0 }"
            @click="localPanel?.scrollIntoView({ block: 'center', behavior: 'smooth' })"
          >
            <span class="text-xs font-medium text-soft">Auf diesem Mac</span>
            <b
              class="font-display text-3xl leading-none tabular-nums"
              :aria-label="local.known ? undefined : 'unbekannt'"
              >{{ local.known ? local.busy : '–' }}</b
            >
            <small class="text-muted">{{
              !local.known
                ? local.reason
                : local.waiting
                  ? (local.waiting === 1 ? '1 wartet' : local.waiting + ' warten') + ' auf dich'
                  : 'Agenten außerhalb von soloops'
            }}</small>
          </button>
        </div>
        <div class="grid items-start gap-3 lg:grid-cols-2">
          <section aria-labelledby="work-title" class="rounded-xl border border-line bg-raised">
            <header class="border-b border-line px-4 py-3">
              <h3 id="work-title" class="font-display font-semibold">soloops arbeitet an</h3>
            </header>
            <ul v-if="active.length" class="divide-y divide-line">
              <li v-for="a in active" :key="a.id">
                <button
                  type="button"
                  class="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-paper"
                  @click="inspect(a.id)"
                >
                  <span class="work-dot mt-1.5" aria-hidden="true" />
                  <span class="min-w-0 flex-1">
                    <b class="block truncate text-sm">{{ a.title }}</b>
                    <small class="block text-muted"
                      >{{ providerNames[a.provider] }} {{ a.phase }} · {{ a.model }}</small
                    >
                    <small v-if="a.goal" class="block truncate text-muted"
                      >Ziel · {{ a.goal }}</small
                    >
                  </span>
                  <small class="shrink-0 text-muted tabular-nums">{{ ago(a.since, now) }}</small>
                </button>
              </li>
            </ul>
            <p v-else class="p-4 text-sm text-soft">
              {{
                count('QUEUED')
                  ? 'Kein Modell arbeitet gerade. ' +
                    (count('QUEUED') === 1
                      ? '1 Auftrag wartet'
                      : count('QUEUED') + ' Aufträge warten') +
                    (info.infra.worker
                      ? ' auf den Worker.'
                      : ', aber der Worker meldet sich nicht.')
                  : count('RUNNING')
                    ? 'Ein Auftrag läuft und ist gerade zwischen zwei Modellaufrufen.'
                    : 'Gerade läuft kein Auftrag. Beschreibe unten ein Ziel, dann siehst du hier jeden Modellaufruf, während er läuft.'
              }}
            </p>
            <div v-if="pending.length" class="border-t border-line">
              <h4 class="px-4 pt-3 text-xs font-semibold text-soft">Wartet auf dich</h4>
              <ul class="divide-y divide-line">
                <li v-for="r in pending.slice(0, 5)" :key="r.id">
                  <button
                    type="button"
                    class="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-paper"
                    :aria-label="'Prüfen: ' + r.title"
                    @click="inspect(r.id)"
                  >
                    <span class="review-dot" aria-hidden="true" />
                    <span class="min-w-0 flex-1">
                      <b class="block truncate text-sm">{{ r.title }}</b>
                      <small class="block truncate text-muted">{{
                        r.kind === 'code' ? 'Code · Sitzung prüfen' : 'Text · lesen und abnehmen'
                      }}</small>
                    </span>
                    <span class="shrink-0 text-xs underline">Prüfen</span>
                  </button>
                </li>
              </ul>
              <p v-if="pending.length > 5" class="px-4 pb-3 text-xs text-soft">
                und {{ pending.length - 5 }} weitere unter „Ergebnisse“
              </p>
            </div>
          </section>
          <div ref="localPanel" data-tour="hub-local">
            <LocalAgents @summary="local = $event" />
          </div>
        </div>
      </section>

      <div class="space-y-3">
        <div v-if="task" class="flex flex-wrap items-center gap-2 bg-paper-2 p-3 text-sm">
          Ticket · {{ task.title }}
          <button class="btn-xs ml-auto" @click="filterProject(project)">Filter entfernen ×</button>
        </div>
        <GoalComposer
          v-if="!taskId"
          data-tour="hub-goal"
          :info="info"
          :project="project"
          @started="started"
          @configure="configure"
        />
        <details
          class="how rounded-xl border border-line bg-raised"
          :open="how"
          @toggle="rememberHow"
        >
          <summary class="px-4 py-3 text-sm font-medium">So arbeitet die Schaltzentrale</summary>
          <ol class="grid gap-px border-t border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
            <li class="bg-raised p-4">
              <p class="eyebrow-muted">1 · Du</p>
              <b class="mt-1 block">Ziel beschreiben</b>
              <p class="mt-1 text-sm text-soft">
                Ein Satz reicht. Projekt und freigegebene Modelle legst du direkt am Eingabefeld
                fest.
              </p>
            </li>
            <li class="bg-raised p-4">
              <p class="eyebrow-muted">2 · Planer-Modell</p>
              <b class="mt-1 block">Bis zu fünf Tickets</b>
              <p class="mt-1 text-sm text-soft">
                Ein Modell zerlegt das Ziel, wählt pro Ticket das passende Modell und begründet es.
                Die Tickets liegen im Board des Projekts.
              </p>
            </li>
            <li class="bg-raised p-4">
              <p class="eyebrow-muted">3 · Worker</p>
              <b class="mt-1 block">Modelle arbeiten nacheinander</b>
              <p class="mt-1 text-sm text-soft">
                Der Worker schickt jedes Ticket an sein Modell und reicht das Ergebnis an das
                nächste weiter. Das läuft weiter, wenn du das Fenster schließt.
              </p>
            </li>
            <li class="bg-raised p-4">
              <p class="eyebrow-muted">4 · Du</p>
              <b class="mt-1 block">Prüfen und abnehmen</b>
              <p class="mt-1 text-sm text-soft">
                Texte bleiben hier unter „Ergebnisse“. Code entsteht in einer Claude-Code-Sitzung
                als Branch oder Pull Request im verbundenen Repository.
              </p>
            </li>
          </ol>
        </details>
      </div>

      <section ref="goalList" aria-labelledby="goals-title" class="scroll-mt-4 space-y-3">
        <div data-tour="hub-goals" class="flex flex-wrap items-center justify-between gap-3">
          <h2 id="goals-title" class="display-lg">Ziele und Tickets</h2>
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
        <p v-if="focus" class="flex flex-wrap items-center gap-2 text-sm">
          Zeigt nur: {{ tiles.find((t) => t.key === focus)?.label }}
          <button class="btn-xs" @click="focus = ''">Alle zeigen ×</button>
        </p>
        <div v-if="shown.length" class="space-y-3">
          <GoalCard
            v-for="group in shown"
            :key="group.id"
            :group="group"
            :project="groupProject(group)"
            :open="isOpen(group.id)"
            :fresh="notice === group.id"
            @inspect="inspect"
            @toggle="toggle(group.id)"
          />
        </div>
        <div
          v-else
          class="rounded-xl border border-dashed border-line-strong py-8 text-center text-sm text-soft"
        >
          <template v-if="search || state || focus"
            >Keine Treffer.
            <button class="underline" @click="resetFilters">Filter löschen</button></template
          >
          <p v-else>
            {{
              taskId
                ? 'Noch kein Auftrag für dieses Ticket.'
                : 'Nach dem Start erscheinen hier der Plan und die einzelnen Tickets.'
            }}
          </p>
        </div>
        <button v-if="info.more && take < 500" class="btn-ghost" @click="loadMore">
          Mehr anzeigen
        </button>
        <p v-if="info.more && take === 500" class="text-sm">
          Die neuesten 500 Treffer. Bitte die Suche eingrenzen.
        </p>
      </section>

      <section aria-labelledby="results-title" class="space-y-3">
        <h2 id="results-title" class="display-lg">Ergebnisse</h2>
        <dl
          data-tour="hub-results"
          class="grid gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-3"
        >
          <div class="bg-raised p-4">
            <dt class="text-sm font-semibold">Texte und Konzepte</dt>
            <dd class="mt-1 text-sm text-soft">
              Bleiben verschlüsselt in soloops. Hier öffnen, kopieren oder als Datei laden.
            </dd>
          </div>
          <div class="bg-raised p-4">
            <dt class="text-sm font-semibold">Tickets</dt>
            <dd class="mt-1 text-sm text-soft">
              Jedes Ticket eines Ziels liegt im Board seines Projekts und wird beim Abnehmen auf
              Wunsch erledigt.
            </dd>
          </div>
          <div class="bg-raised p-4">
            <dt class="text-sm font-semibold">Code und Anwendungen</dt>
            <dd class="mt-1 text-sm text-soft">
              Entstehen nicht in soloops, sondern in einer Claude-Code-Sitzung: als Branch oder Pull
              Request im verbundenen Repository. soloops führt keinen Merge und kein Deployment aus.
            </dd>
          </div>
        </dl>
        <ResultList :results="outcomes" :more="!!live?.more" @inspect="inspect" />
      </section>

      <section aria-labelledby="system-title" class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 id="system-title" class="display-lg">System</h2>
          <button class="btn-xs" :aria-expanded="setup" @click="configure">
            {{ setup ? 'Schließen' : 'Modelle einrichten' }}
          </button>
        </div>
        <p class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-soft">
          <span>PostgreSQL · Aufträge und Ergebnisse</span>
          <span>Redis · {{ info.infra.redis ? 'verbunden' : 'getrennt' }}</span>
          <span>Worker · {{ info.infra.worker ? 'aktiv' : 'kein Signal' }}</span>
        </p>
        <details class="rounded-xl border border-line bg-raised p-3">
          <summary class="text-sm font-medium">
            Alle Systeme und Gesamtverbrauch ·
            {{ calls }} {{ calls === 1 ? 'Aufruf' : 'Aufrufe' }}
            <template v-if="calls">
              ·
              <template v-if="info.providers.some((p) => p.usageReported || p.tokens)">
                {{ info.providers.reduce((sum, p) => sum + p.tokens, 0).toLocaleString('de-DE') }}
                gemeldete Tokens
              </template>
              <template v-else>Tokenverbrauch unbekannt</template>
            </template>
          </summary>
          <p class="my-3 text-xs text-muted">
            Repositories und Workflows sind Verbindungen des Projekts. Die tatsächlich aufgerufenen
            Modelle stehen am jeweiligen Ticket.
          </p>
          <AgentMap :info="info" :project="project" @compose="compose" @settings="configure" />
        </details>
        <div v-if="setup" ref="settings">
          <AIConnections :project="project" @saved="refresh" />
        </div>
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
.tile-button {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
  text-align: left;
  padding: 14px 16px;
  border: 1px solid var(--color-line);
  border-radius: 12px;
  background: var(--color-raised);
  transition: border-color 150ms;
}
.tile-button:hover,
.tile-button.on {
  border-color: var(--color-ink);
}
.tile-button.on {
  box-shadow: inset 0 0 0 1px var(--color-ink);
}
.tile-button.running b {
  color: var(--color-blue);
}
.tile-button.failed b {
  color: var(--color-bad);
}
.tile-button.review {
  background: var(--color-acid);
  border-color: var(--color-ink);
}
.tile-button.review span,
.tile-button.review small {
  color: var(--color-ink);
}
.work-dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 100%;
  background: var(--color-blue);
  animation: work 1.6s ease-in-out infinite;
}
@keyframes work {
  50% {
    box-shadow: 0 0 0 5px rgb(56 84 189 / 0.18);
  }
}
.review-dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 100%;
  background: var(--color-acid);
  outline: 1px solid var(--color-ink);
}
.how summary {
  cursor: pointer;
}
@media (prefers-reduced-motion: reduce) {
  .work-dot {
    animation: none;
  }
}
</style>
