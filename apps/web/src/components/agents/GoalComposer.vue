<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  agentResource,
  resourceNames,
  type AgentResource,
  providerNames,
  type AgentProvider,
  type AgentOverview,
} from '@soloops/shared'
import { api } from '@/api'

const props = defineProps<{ info: AgentOverview; project: string }>()
const emit = defineEmits<{ started: [id: string]; configure: [] }>()
const objective = ref('')
const context = ref('')
const dirty = ref(false)
const excluded = ref<AgentProvider[]>(['grok'])
const code = ref(false)
const resources = ref<AgentResource[]>([])
const available = computed(() =>
  agentResource.options.filter((key) => {
    if (!props.project) return false
    if (key === 'board') return true
    return (key === 'ci' ? props.info.infra.repos : props.info.infra.workflows).some(
      (item) => item.projectId === props.project,
    )
  }),
)
const loading = ref(false)
const failed = ref(false)
const busy = ref(false)
const error = ref('')
const selected = computed(() => props.info.projects.find((p) => p.id === props.project))
const models = computed(() => props.info.providers.filter((p) => p.key !== 'code' && p.configured))
const allowed = computed(() =>
  models.value.filter((p) => !excluded.value.includes(p.key)).map((p) => p.key),
)
const botStatus = ref('')
const botPrompt = computed(() =>
  [objective.value.trim(), context.value.trim() ? 'Projektkontext:\n' + context.value.trim() : '']
    .filter(Boolean)
    .join('\n\n'),
)
watch(botPrompt, () => {
  botStatus.value = ''
})
async function copyForBot() {
  try {
    await navigator.clipboard.writeText(botPrompt.value)
    botStatus.value =
      'Kopiert. Jetzt in Grok Bot einfügen. In Soloops wurde kein Auftrag gestartet.'
  } catch {
    botStatus.value =
      'Kopieren nicht möglich. Markiere den Text in der Vorschau und kopiere ihn manuell.'
  }
}
const requestId = ref('')
let generation = 0
async function refreshContext() {
  const id = ++generation
  loading.value = true
  failed.value = false
  error.value = ''
  dirty.value = false
  context.value = ''
  try {
    if (props.project) {
      const result = await api.get<{ context: string }>(
        '/api/agents/context/' + encodeURIComponent(props.project),
      )
      if (id === generation) context.value = result.context
    }
  } catch {
    if (id === generation) failed.value = true
  } finally {
    if (id === generation) loading.value = false
  }
}
watch(
  () => props.project,
  () => {
    resources.value = []
    code.value = false
    if (!excluded.value.includes('grok')) excluded.value = [...excluded.value, 'grok']
    void refreshContext()
  },
  { immediate: true },
)
watch(
  () => props.info.counts.ACCEPTED,
  () => {
    if (!dirty.value && !objective.value && !busy.value) void refreshContext()
  },
)
watch([objective, context, code, resources, excluded, () => props.project], () => {
  requestId.value = ''
})
async function start() {
  if (
    busy.value ||
    failed.value ||
    loading.value ||
    !objective.value.trim() ||
    !allowed.value.length
  )
    return
  busy.value = true
  error.value = ''
  const project = props.project
  try {
    requestId.value ||= crypto.randomUUID()
    const result = await api.post<{ id: string }>('/api/agents/goals', {
      id: requestId.value,
      objective: objective.value,
      context: context.value,
      projectId: project || undefined,
      resources: resources.value.filter((key) => available.value.includes(key)),
      allowed: code.value && selected.value?.code ? [...allowed.value, 'code'] : allowed.value,
    })
    objective.value = ''
    resources.value = []
    code.value = false
    if (project === props.project && dirty.value) void refreshContext()
    if (project === props.project) emit('started', result.id)
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <form class="rounded-2xl border border-line-strong bg-raised shadow-sm" @submit.prevent="start">
    <fieldset :disabled="busy" class="min-w-0">
      <div class="p-5">
        <label for="agent-goal" class="block font-display text-xl font-semibold"
          >Was möchtest du erreichen?</label
        >
        <p class="mt-1 text-sm text-soft">
          Soloops plant bis zu fünf Tickets, wählt für jedes ein Modell und gibt die Ergebnisse
          weiter.
        </p>
        <textarea
          id="agent-goal"
          v-model="objective"
          class="mt-3 block w-full resize-y text-base outline-none focus-visible:outline-blue"
          rows="3"
          required
          maxlength="4000"
          placeholder="Zum Beispiel: Plane den Relaunch unserer Website und erstelle eine priorisierte Checkliste mit Abnahmekriterien."
        />
        <details class="mt-2 text-sm">
          <summary class="text-soft">
            {{ selected?.name || 'Ohne Projekt' }} · Kontext
            {{ context.length ? '(' + context.length + ' Zeichen)' : 'ergänzen' }} und Modelle
          </summary>
          <p class="mt-3 text-xs text-muted">
            Projektbeschreibung, verbundene Repositories und Auszüge aus bis zu drei abgenommenen
            KI-Tickets. Änderungen gelten für dieses Ziel.
          </p>
          <textarea
            v-model="context"
            :disabled="loading || failed"
            class="input mt-2"
            rows="5"
            maxlength="8000"
            aria-label="Projektkontext"
            @input="dirty = true"
          />
          <button v-if="project" type="button" class="btn-xs" @click="refreshContext">
            Kontext neu laden
          </button>
          <div class="mt-3 flex flex-wrap gap-3">
            <label v-for="m in models" :key="m.key" class="flex items-center gap-2"
              ><input
                type="checkbox"
                :checked="allowed.includes(m.key)"
                @change="
                  excluded = excluded.includes(m.key)
                    ? excluded.filter((p) => p !== m.key)
                    : [...excluded, m.key]
                "
              />{{ providerNames[m.key] }} · {{ m.model }}</label
            >
          </div>
          <p v-if="models.some((m) => m.key === 'grok')" class="mt-2 text-xs text-soft">
            Grok ist standardmäßig aus. Aktiviere es nur für öffentliche oder anonymisierte Inhalte.
          </p>
          <div v-if="available.length" class="mt-4">
            <p class="font-semibold">Datenquellen für dieses Ziel</p>
            <p class="mt-1 text-xs text-soft">
              Die KI wählt pro Ticket aus den freigegebenen Quellen. Titel, Status und Termine
              werden beim Start gelesen und können über Ergebnisse an weitere gewählte Anbieter
              gelangen. Workflows werden nicht gestartet.
            </p>
            <div class="mt-2 flex flex-wrap gap-3">
              <label v-for="key in available" :key="key" class="flex items-center gap-2"
                ><input v-model="resources" type="checkbox" :value="key" />{{
                  resourceNames[key]
                }}</label
              >
            </div>
          </div>
          <label v-if="selected?.code" class="mt-3 flex items-center gap-2"
            ><input v-model="code" type="checkbox" />Claude Code darf für das letzte Ticket die
            hinterlegte Repository-Routine starten.</label
          >
        </details>
        <details class="mt-2 text-sm">
          <summary class="text-soft">Für Grok Bot kopieren</summary>
          <p class="my-2 text-xs text-muted">
            Prüfe Ziel und Kontext vor dem Einfügen in Grok Bot. Ergebnisse werden nicht automatisch
            zurückübertragen.
          </p>
          <textarea
            readonly
            aria-label="Vorschau für Grok Bot"
            class="input"
            rows="4"
            :value="botPrompt"
          />
          <button
            type="button"
            class="btn-xs"
            :disabled="loading || failed || !objective.trim()"
            @click="copyForBot"
          >
            Ziel und Kontext kopieren
          </button>
          <p v-if="botStatus" role="status" class="mt-1 text-xs">{{ botStatus }}</p>
        </details>
        <p v-if="selected?.status === 'ARCHIVED'" class="mt-2 text-sm text-warn">
          Dieses Projekt ist archiviert. Wähle ein aktives Projekt.
        </p>
        <p v-if="failed" role="alert" class="mt-2 text-sm text-bad">
          Kontext nicht verfügbar.
          <button type="button" class="underline" @click="refreshContext">Erneut laden</button>
        </p>
        <p v-if="error" role="alert" class="mt-2 text-sm text-bad">{{ error }}</p>
      </div>
      <div
        class="flex flex-wrap items-center justify-between gap-4 rounded-b-2xl border-t border-line bg-paper px-5 py-4"
      >
        <div class="min-w-0 flex-1 text-xs text-soft">
          <p v-if="allowed.length" class="mb-1 font-semibold text-ink">
            Automatische Auswahl · {{ allowed.map((k) => providerNames[k]).join(' / ')
            }}{{ code ? ' / Claude Code' : '' }}
          </p>
          <p v-if="resources.length">
            Bei Bedarf · {{ resources.map((key) => resourceNames[key]).join(' / ') }}
          </p>
          <p v-if="!models.length">Für die Planung fehlt ein API-Schlüssel.</p>
          <p v-else-if="!allowed.length">
            Öffne „Kontext und Modelle“ und aktiviere mindestens ein Textmodell.
          </p>
          <template v-else>
            Ziel, Kontext und Zwischenergebnisse gehen an ausgewählte Anbieter. Maximal sechs
            kostenpflichtige Aufrufe pro Durchlauf.
            <span v-if="allowed.includes('grok')"
              >Für Grok nur öffentliche oder anonymisierte Inhalte verwenden.</span
            >
          </template>
        </div>
        <button
          v-if="models.length"
          class="btn-primary"
          :disabled="
            !objective.trim() ||
            !allowed.length ||
            loading ||
            failed ||
            !info.infra.worker ||
            selected?.status === 'ARCHIVED'
          "
        >
          {{ busy ? 'Wird gestartet …' : 'Ziel starten →' }}
        </button>
        <button v-else type="button" class="btn-primary" @click="emit('configure')">
          Modell verbinden
        </button>
      </div>
    </fieldset>
  </form>
</template>
