<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { api } from '@/api'
import { useOnboarding } from '@/stores/onboarding'
import { question } from '@/dialog'

const shortcutLabel = /Mac/.test(navigator.platform) ? '⌘⇧E' : 'Strg ⇧ E'
const onboarding = useOnboarding()
const dialog = ref<HTMLDialogElement>()
const title = ref('')
const body = ref('')
const note = ref(false)
const busy = ref(false)
const error = ref('')
const emit = defineEmits<{ created: [kind: 'notes' | 'tasks'] }>()
function open() {
  if (onboarding.releaseOpen || onboarding.tourOpen || question.value || dialog.value?.open) return
  dialog.value?.showModal()
}
function shortcut(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
    e.preventDefault()
    if (!e.repeat) open()
  }
}
onMounted(() => window.addEventListener('keydown', shortcut))
onUnmounted(() => window.removeEventListener('keydown', shortcut))
async function save() {
  if (busy.value || !title.value.trim()) return
  busy.value = true
  error.value = ''
  try {
    const data = { title: title.value.trim() }
    if (note.value) await api.post('/api/notes', { ...data, body: body.value })
    else await api.post('/api/action-items', data)
    emit('created', note.value ? 'notes' : 'tasks')
    title.value = ''
    body.value = ''
    dialog.value?.close()
  } catch (err) {
    error.value = (err as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <button
    data-tour="capture"
    class="btn-primary shrink-0"
    aria-keyshortcuts="Meta+Shift+E Control+Shift+E"
    title="Schnellerfassung (⌘⇧E / Strg+Umschalt+E)"
    @click="open"
  >
    + Erfassen
    <kbd class="hidden text-[11px] font-normal text-paper/75 xl:inline">{{ shortcutLabel }}</kbd>
  </button>
  <dialog
    ref="dialog"
    class="m-auto w-[min(94vw,30rem)] border border-ink bg-raised p-6 text-ink shadow-xl backdrop:bg-ink/50"
    aria-label="Schnellerfassung"
    @cancel="busy && $event.preventDefault()"
  >
    <form class="grid gap-4" @submit.prevent="save">
      <h2 class="font-display text-2xl font-semibold">Schnellerfassung</h2>
      <div class="flex gap-2">
        <button
          v-for="kind in ['Aufgabe', 'Notiz']"
          :key="kind"
          type="button"
          :disabled="busy"
          :aria-pressed="note === (kind === 'Notiz')"
          :class="note === (kind === 'Notiz') ? 'btn-primary' : 'btn-ghost'"
          @click="note = kind === 'Notiz'"
        >
          {{ kind }}
        </button>
      </div>
      <input
        v-model="title"
        class="input"
        autofocus
        required
        aria-label="Titel"
        :disabled="busy"
        :placeholder="note ? 'Titel der Notiz' : 'Was ist zu tun?'"
      />
      <textarea
        v-if="note"
        v-model="body"
        aria-label="Notiztext"
        class="input"
        rows="5"
        placeholder="Notiztext"
        :disabled="busy"
      />
      <p v-if="error" role="alert" class="text-sm text-bad">{{ error }}</p>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn-ghost" :disabled="busy" @click="dialog?.close()">
          Schließen</button
        ><button class="btn-primary" :disabled="busy || !title.trim()">Speichern</button>
      </div>
    </form>
  </dialog>
</template>
