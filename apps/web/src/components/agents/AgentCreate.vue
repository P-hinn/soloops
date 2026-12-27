<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  agentProvider,
  providerNames,
  type AgentProvider,
  type AgentOverview,
  type AgentInput,
} from '@soloops/shared'
import { api } from '@/api'
import type { Task } from '@/lib/tasks'
const props = defineProps<{
  info: AgentOverview
  project: string
  task?: Task
  initial?: AgentProvider
}>()
const emit = defineEmits<{ close: []; created: [id: string, project: string] }>()
const dialog = ref<HTMLDialogElement>()
const title = ref(props.task?.title.slice(0, 160) ?? '')
const brief = ref('')
const ticket = ref(!!props.task)
const projectId = ref(props.task?.projectId ?? props.project)
const first = ref<AgentProvider>(
  props.initial ??
    props.info.providers.find((p) => p.configured && p.key !== 'code')?.key ??
    'claude',
)
const second = ref<AgentProvider | ''>('')
const third = ref<AgentProvider | ''>('')
const code = computed(() => first.value === 'code')
const choices = agentProvider.options.filter((k) => k !== 'code')
const plan = computed<AgentProvider[]>(() =>
  code.value || !second.value
    ? [first.value]
    : [first.value, second.value, ...(third.value ? [third.value] : [])],
)
const missing = computed(() =>
  [...new Set(plan.value)].filter((p) =>
    p === 'code'
      ? !props.info.projects.find((pr) => pr.id === projectId.value)?.code
      : !props.info.providers.find((s) => s.key === p)?.configured,
  ),
)
const error = ref('')
const busy = ref(false)
const ready = computed(
  () =>
    !busy.value &&
    !!brief.value.trim() &&
    !!title.value.trim() &&
    (!code.value || !!projectId.value),
)
// LAN instances may not be secure contexts. getRandomValues works on them too.
const bytes = crypto.getRandomValues(new Uint8Array(16))
bytes[6] = (bytes[6]! & 15) | 64
bytes[8] = (bytes[8]! & 63) | 128
const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
  .join('')
  .replace(/(.{8})(.{4})(.{4})(.{4})(.+)/, '$1-$2-$3-$4-$5')
onMounted(() => dialog.value?.showModal())
async function submit(start: boolean) {
  if (!ready.value) return
  busy.value = true
  try {
    const input: AgentInput = {
      id,
      taskId: props.task?.id,
      projectId: projectId.value || null,
      title: title.value,
      brief: brief.value,
      ticket: ticket.value || code.value,
      plan: plan.value,
      start,
    }
    const response = await api.post<{ id: string }>('/api/agents', input)
    emit('created', response.id, projectId.value)
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <dialog
    ref="dialog"
    class="composer"
    aria-label="Neuer Auftrag"
    @cancel.prevent="!busy && emit('close')"
  >
    <form class="space-y-5" @submit.prevent="submit(false)">
      <div class="flex items-start justify-between">
        <div>
          <p class="eyebrow mb-2">Schaltzentrale</p>
          <h2 class="display-lg">{{ task ? 'Ticket beauftragen' : 'Neuer Auftrag' }}</h2>
        </div>
        <button type="button" class="btn-xs" :disabled="busy" @click="emit('close')">
          Schließen ×
        </button>
      </div>
      <div class="grid gap-3 md:grid-cols-2">
        <label
          ><span class="label">Projekt</span
          ><select v-model="projectId" class="input" :disabled="!!task">
            <option value="">Ohne Projekt</option>
            <option
              v-for="p in info.projects"
              :key="p.id"
              :value="p.id"
              :disabled="p.status === 'ARCHIVED'"
            >
              {{ p.name }}
            </option>
          </select></label
        >
        <label
          ><span class="label">Ausführung</span
          ><select v-model="first" class="input">
            <option v-for="p in info.providers" :key="p.key" :value="p.key">
              {{ providerNames[p.key] }} · {{ p.key === 'code' ? 'Repository' : 'Text' }}
            </option>
          </select></label
        >
      </div>
      <label class="block"
        ><span class="label">Titel</span
        ><input
          v-model="title"
          class="input"
          required
          maxlength="160"
          placeholder="Was möchtest du erreichen?"
      /></label>
      <label class="block"
        ><span class="label">Auftrag und Abnahmekriterien</span
        ><textarea
          v-model="brief"
          required
          rows="5"
          class="input"
          maxlength="12000"
          placeholder="Ziel, Kontext und gewünschtes Ergebnis"
        />
      </label>
      <div v-if="!code" class="grid gap-3 md:grid-cols-2">
        <label
          ><span class="label">2 · Prüfung</span
          ><select v-model="second" class="input">
            <option value="">Keine Prüfung</option>
            <option v-for="p in choices" :key="p" :value="p">{{ providerNames[p] }}</option>
          </select></label
        >
        <label
          ><span class="label">3 · Überarbeitung</span
          ><select v-model="third" class="input" :disabled="!second">
            <option value="">Keine Überarbeitung</option>
            <option v-for="p in choices" :key="p" :value="p">{{ providerNames[p] }}</option>
          </select></label
        >
      </div>
      <label v-if="!task && !code" class="flex items-center gap-2 text-sm"
        ><input v-model="ticket" type="checkbox" />Auch als Ticket im Aufgabenboard anlegen</label
      >
      <div class="bg-paper-2 p-4 text-sm">
        <strong>{{ plan.map((k) => providerNames[k]).join(' → ') }}</strong>
        <p v-if="code" class="mt-1">
          Startet eine Claude-Code-Routine mit Repository-Zugriff. Titel und Auftrag werden
          übergeben. Fortschritt und Änderungen prüfst du in der verlinkten Sitzung.
          {{ task ? '' : 'Ein Ticket wird angelegt.' }}
        </p>
        <p v-else class="mt-1">
          Nur Titel und Auftrag{{
            plan.length > 1 ? ' sowie alle vorherigen Antworten dieses Ablaufs' : ''
          }}
          gehen an diese APIs. Kein Zugriff auf Repository, Websuche oder Kundendatenbank. Kosten je
          Aufruf sind möglich.
        </p>
        <p v-if="plan.includes('grok')" class="mt-2 text-warn">
          Verwende für Grok nur öffentliche oder anonymisierte Inhalte.
        </p>
        <p v-if="missing.length" class="mt-2 text-warn">
          {{
            code
              ? 'Projekt mit eingerichteter Cloud-Routine wählen.'
              : 'API-Schlüssel fehlt für ' + missing.map((k) => providerNames[k]).join(', ') + '.'
          }}
          Du kannst einen Entwurf speichern.
        </p>
      </div>
      <p v-if="error" role="alert" class="text-sm text-bad">{{ error }}</p>
      <footer class="flex flex-wrap justify-end gap-2">
        <button class="btn-ghost" :disabled="!ready">Entwurf speichern</button>
        <button
          type="button"
          class="btn-acid"
          :disabled="!ready || !!missing.length"
          @click="submit(true)"
        >
          {{ code ? 'Ticket an Claude Code übergeben' : 'Jetzt starten' }} →
        </button>
      </footer>
    </form>
  </dialog>
</template>
<style scoped>
.composer {
  margin: auto;
  max-width: min(660px, 94vw);
  width: 100%;
  max-height: 92dvh;
  background: var(--color-raised);
  color: var(--color-ink);
  padding: clamp(16px, 3vw, 32px);
  border: 1px solid var(--color-ink);
}
.composer::backdrop {
  background: #17171470;
}
</style>
