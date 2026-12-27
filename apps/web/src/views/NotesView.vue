<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { api } from '@/api'
import PageHeader from '@/components/PageHeader.vue'
import MarkdownBlock from '@/components/MarkdownBlock.vue'
import { ask } from '@/dialog'

const route = useRoute()
const router = useRouter()
const saving = ref(false)
const saveError = ref('')

type Note = {
  id: string
  title: string
  body: string
  tags: string[]
  pinned: boolean
  projectId: string | null
  updatedAt: string
  project?: { id: string; key: string; color: string } | null
}
type Project = { id: string; key: string; name: string }

const notes = ref<Note[]>([])
const projects = ref<Project[]>([])
const tags = ref<{ tag: string; count: number }[]>([])
const query = ref('')
const activeTag = ref('')
const selected = ref<Note | null>(null)
const editing = ref(false)
const draft = ref({ title: '', body: '', tags: '', projectId: '' })

function refreshCapture(event: Event) {
  if ((event as CustomEvent).detail === 'notes') void load()
}
onMounted(() => window.addEventListener('soloops:created', refreshCapture))
onUnmounted(() => window.removeEventListener('soloops:created', refreshCapture))

async function load() {
  notes.value = await api.get<Note[]>('/api/notes', {
    q: query.value || undefined,
    tag: activeTag.value || undefined,
  })
  tags.value = await api.get<{ tag: string; count: number }[]>('/api/notes/tags')
}

let handle: ReturnType<typeof setTimeout> | null = null
watch([query, activeTag], () => {
  if (handle) clearTimeout(handle)
  handle = setTimeout(load, 250)
})

function open(note: Note) {
  selected.value = note
  editing.value = false
}

function newNote() {
  selected.value = null
  editing.value = true
  draft.value = { title: '', body: '', tags: '', projectId: '' }
}

function edit(note: Note) {
  selected.value = note
  editing.value = true
  draft.value = {
    title: note.title,
    body: note.body,
    tags: note.tags.join(', '),
    projectId: note.projectId ?? '',
  }
}

async function save() {
  const payload = {
    title: draft.value.title,
    body: draft.value.body,
    tags: draft.value.tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
    projectId: draft.value.projectId || null,
  }
  if (saving.value || !payload.title.trim()) return
  saving.value = true
  saveError.value = ''
  try {
    const saved = selected.value
      ? await api.patch<Note>(`/api/notes/${selected.value.id}`, payload)
      : await api.post<Note>('/api/notes', payload)
    open(saved)
    if (route.params.id || route.query.new) await router.replace('/notes')
    await load()
  } catch {
    saveError.value = editing.value
      ? 'Speichern fehlgeschlagen. Dein Entwurf bleibt erhalten.'
      : 'Notiz gespeichert. Liste konnte nicht aktualisiert werden.'
  } finally {
    saving.value = false
  }
}

async function remove(note: Note) {
  if (!(await ask(`"${note.title}" löschen?`))) return
  await api.del(`/api/notes/${note.id}`)
  selected.value = null
  if (route.params.id) await router.replace('/notes')
  await load()
}

const missing = ref(false)
async function showNote() {
  missing.value = false
  const id = route.params.id
  if (!id || typeof id !== 'string') return
  try {
    const note =
      notes.value.find((n) => n.id === id) ??
      (await api.get<Note>('/api/notes/' + encodeURIComponent(id)))
    if (route.params.id === id) open(note)
  } catch {
    if (route.params.id === id) missing.value = true
  }
}
watch(() => route.params.id, showNote)
onMounted(async () => {
  projects.value = await api.get<Project[]>('/api/projects')
  await load()
  if (route.query.new) newNote()
  else await showNote()
})
</script>

<template>
  <div>
    <PageHeader title="Notizen" :subtitle="`${notes.length} Einträge`">
      <template #actions>
        <button class="btn-primary" @click="newNote">Neue Notiz</button>
      </template>
    </PageHeader>

    <p v-if="saveError" role="alert" class="mb-3 text-sm text-bad">{{ saveError }}</p>
    <p v-if="missing" role="alert">Diese Notiz konnte nicht geladen werden.</p>
    <div class="grid gap-4 lg:grid-cols-[320px_1fr]">
      <div class="min-w-0 space-y-3">
        <input v-model="query" class="input" placeholder="Volltextsuche …" />

        <div class="flex flex-wrap gap-1">
          <button
            class="badge"
            :class="activeTag === '' ? 'badge-acid' : 'hover:border-ink'"
            @click="activeTag = ''"
          >
            alle
          </button>
          <button
            v-for="t in tags"
            :key="t.tag"
            class="badge"
            :class="activeTag === t.tag ? 'badge-acid' : 'hover:border-ink'"
            @click="activeTag = t.tag"
          >
            {{ t.tag }} · {{ t.count }}
          </button>
        </div>

        <div
          class="max-h-[40vh] overflow-y-auto rounded-xl border border-line bg-raised lg:max-h-[70vh]"
        >
          <button
            v-for="n in notes"
            :key="n.id"
            class="block w-full px-3 py-2 text-left hover:bg-ink/5"
            :class="
              selected?.id === n.id
                ? 'border-l-2 border-ink bg-paper-2'
                : 'border-l-2 border-transparent'
            "
            @click="open(n)"
          >
            <div class="flex items-center gap-2">
              <span v-if="n.pinned" class="text-xs text-warn">★</span>
              <span class="truncate text-sm font-medium">{{ n.title }}</span>
            </div>
            <div class="mt-0.5 flex items-center gap-2 text-xs text-muted">
              <span v-if="n.project">{{ n.project.key }}</span>
              <span>{{ new Date(n.updatedAt).toLocaleDateString('de-DE') }}</span>
            </div>
          </button>
          <p v-if="!notes.length" class="p-4 text-center text-sm text-muted">Nichts gefunden.</p>
        </div>
      </div>

      <div class="card min-w-0 min-h-96" :class="{ 'max-lg:order-first': editing || selected }">
        <template v-if="editing">
          <input v-model="draft.title" class="input mb-3" placeholder="Titel" />
          <textarea
            v-model="draft.body"
            rows="18"
            class="input font-mono text-xs"
            placeholder="Markdown …"
          />
          <div class="mt-3 grid gap-3 md:grid-cols-2">
            <div>
              <label class="label">Tags (kommagetrennt)</label>
              <input v-model="draft.tags" class="input" />
            </div>
            <div>
              <label class="label">Projekt</label>
              <select v-model="draft.projectId" class="input">
                <option value="">—</option>
                <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.key }}</option>
              </select>
            </div>
          </div>
          <div class="mt-3 flex justify-end gap-2">
            <button class="btn-ghost" @click="editing = false">Abbrechen</button>
            <button class="btn-primary" :disabled="saving || !draft.title.trim()" @click="save">
              {{ saving ? 'Speichert …' : 'Speichern' }}
            </button>
          </div>
        </template>

        <template v-else-if="selected">
          <div class="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 class="text-lg font-semibold">{{ selected.title }}</h2>
              <div class="mt-1 flex flex-wrap gap-1">
                <span v-for="t in selected.tags" :key="t" class="badge bg-paper-2 text-soft">
                  {{ t }}
                </span>
              </div>
            </div>
            <div class="flex gap-2">
              <button class="btn-ghost" @click="edit(selected)">Bearbeiten</button>
              <button class="btn-danger" @click="remove(selected)">Löschen</button>
            </div>
          </div>
          <MarkdownBlock :source="selected.body" />
        </template>

        <p v-else class="py-16 text-center text-sm text-muted">
          Notiz links auswählen oder neue anlegen.
        </p>
      </div>
    </div>
  </div>
</template>
