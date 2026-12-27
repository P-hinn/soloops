<script setup lang="ts">
/**
 * Creating a project and editing one — the same form.
 *
 * Used by the list and by the project page: a project could be created with a
 * key, a budget and a due date and then never be corrected again, which made
 * a typo in the key something you had to live with.
 *
 * It reads the project itself rather than taking it from the caller: the list
 * endpoint does not carry rate, budget and description, and a form filled from
 * it would send those back as null — editing the name would quietly wipe the
 * budget. It writes it itself too, so both callers only have to reload.
 */
import { onMounted, ref } from 'vue'
import { api } from '@/api'
import {
  PROJECT_STATUSES,
  draftOf,
  emptyDraft,
  projectPayload,
  statusLabel,
  type ProjectFields,
} from '@/lib/projects'

type Client = { id: string; name: string; company: string | null }

/** No id means a new project. */
const props = defineProps<{ projectId?: string | null }>()
const emit = defineEmits<{ saved: [id: string]; cancel: [] }>()

const clients = ref<Client[]>([])
const draft = ref(emptyDraft())
const loading = ref(Boolean(props.projectId))
const error = ref('')
const busy = ref(false)

// WebKit can reject a cleared date on submit even though validity.valid is
// true. Rebuild only the cleared control, leaving partial input untouched.
const dateKeys = ref({ startsOn: 0, dueOn: 0 })
function resetClearedDate(field: 'startsOn' | 'dueOn', event: Event) {
  const input = event.target as HTMLInputElement
  if (!input.value && input.validity.valid) dateKeys.value[field]++
}

// The button clears the model; WebKit needs a fresh control to drop its segments.
function clearDue() {
  draft.value.dueOn = ''
  dateKeys.value.dueOn++
}

async function save() {
  error.value = ''
  busy.value = true
  try {
    const payload = projectPayload(draft.value)
    const saved = props.projectId
      ? await api.patch<{ id: string }>(`/api/projects/${props.projectId}`, payload)
      : await api.post<{ id: string }>('/api/projects', payload)
    emit('saved', saved.id)
  } catch (err) {
    error.value = (err as Error).message
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  try {
    const [list, project] = await Promise.all([
      api.get<Client[]>('/api/clients'),
      props.projectId
        ? api.get<ProjectFields>(`/api/projects/${props.projectId}`)
        : Promise.resolve(null),
    ])
    clients.value = list
    if (project) draft.value = draftOf(project)
  } catch (err) {
    error.value = (err as Error).message
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <p v-if="loading" class="card text-sm text-muted">Lädt …</p>

  <form v-else class="card grid gap-3 md:grid-cols-4" @submit.prevent="save">
    <div>
      <label class="label" for="project-key">Kürzel</label>
      <input
        id="project-key"
        v-model="draft.key"
        class="input uppercase"
        placeholder="ACME-DWH"
        required
      />
    </div>
    <div class="md:col-span-2">
      <label class="label" for="project-name">Name</label>
      <input id="project-name" v-model="draft.name" class="input" required />
    </div>
    <div>
      <label class="label" for="project-client">Kunde</label>
      <select id="project-client" v-model="draft.clientId" class="input">
        <option value="">Intern</option>
        <option v-for="c in clients" :key="c.id" :value="c.id">{{ c.company ?? c.name }}</option>
      </select>
    </div>

    <div>
      <label class="label" for="project-status">Status</label>
      <select id="project-status" v-model="draft.status" class="input">
        <option v-for="s in PROJECT_STATUSES" :key="s" :value="s">{{ statusLabel(s) }}</option>
      </select>
    </div>
    <div>
      <label class="label" for="project-starts">Start</label>
      <input
        id="project-starts"
        :key="'startsOn-' + dateKeys.startsOn"
        v-model="draft.startsOn"
        type="date"
        class="input"
        @change="resetClearedDate('startsOn', $event)"
      />
    </div>
    <div>
      <div class="flex items-baseline justify-between">
        <label class="label" for="project-due">Deadline</label>
        <button
          v-if="draft.dueOn"
          type="button"
          class="text-xs text-muted hover:underline"
          aria-label="Deadline entfernen"
          @click="clearDue"
        >
          Entfernen
        </button>
      </div>
      <input
        id="project-due"
        :key="'dueOn-' + dateKeys.dueOn"
        v-model="draft.dueOn"
        type="date"
        class="input"
        @change="resetClearedDate('dueOn', $event)"
      />
    </div>
    <div>
      <label class="label" for="project-color">Farbe</label>
      <input
        id="project-color"
        v-model="draft.color"
        type="color"
        class="h-9 w-full rounded border border-line bg-paper"
      />
    </div>

    <div>
      <label class="label" for="project-rate">Stundensatz (€)</label>
      <input
        id="project-rate"
        v-model="draft.hourlyRate"
        class="input tabular-nums"
        inputmode="decimal"
        placeholder="Kunde / Default"
      />
    </div>
    <div>
      <label class="label" for="project-budget">Budget (€)</label>
      <input
        id="project-budget"
        v-model="draft.budget"
        class="input tabular-nums"
        inputmode="decimal"
        placeholder="offen"
      />
    </div>

    <div class="md:col-span-4">
      <label class="label" for="project-description">Beschreibung (Markdown)</label>
      <textarea id="project-description" v-model="draft.description" rows="4" class="input" />
    </div>

    <p v-if="error" class="text-sm text-bad md:col-span-4">{{ error }}</p>

    <div class="flex items-end justify-end gap-2 md:col-span-4">
      <button type="button" class="btn-ghost" @click="emit('cancel')">Abbrechen</button>
      <button class="btn-primary" :disabled="busy">
        {{ busy ? 'Speichert …' : props.projectId ? 'Speichern' : 'Anlegen' }}
      </button>
    </div>
  </form>
</template>
