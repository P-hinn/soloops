<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { api } from '@/api'
import SettingsForm from '@/components/SettingsForm.vue'

type Project = { id: string; key: string; name: string; trigger?: string; managed: boolean }
const props = defineProps<{ project?: string }>()
const emit = defineEmits<{ saved: [] }>()
const providers = [
  {
    title: 'Claude · Anthropic',
    modelProvider: 'claude',
    group: 'keys.anthropic',
    name: 'Anthropic',
    url: 'https://platform.claude.com/settings/keys',
  },
  {
    title: 'ChatGPT · OpenAI',
    modelProvider: 'openai',
    group: 'keys.openai',
    name: 'OpenAI',
    url: 'https://platform.openai.com/api-keys',
  },
  {
    modelProvider: 'grok',
    title: 'Grok · xAI API',
    group: 'keys.xai',
    name: 'xAI',
    url: 'https://console.x.ai/',
  },
] as const
const fallback = ref('')
async function openPortal(event: MouseEvent, provider: (typeof providers)[number]) {
  const bridge = window.__TAURI__?.core
  if (!bridge) return
  event.preventDefault()
  fallback.value = ''
  try {
    await bridge.invoke('open_provider_portal', { provider: provider.group.slice(5) })
  } catch {
    fallback.value = provider.url
    window.open(provider.url, '_blank', 'noopener,noreferrer')
  }
}
const projects = ref<Project[]>([])
const id = ref(props.project || '')
const active = computed(() => projects.value.find((p) => p.id === id.value))
const trigger = ref('')
const token = ref('')
const error = ref('')
const message = ref('')
const busy = ref(false)
const removing = ref(false)
watch(
  () => props.project,
  (p) => {
    id.value = p || ''
  },
)
watch(id, () => {
  token.value = ''
  trigger.value = ''
  message.value = ''
  error.value = ''
  removing.value = false
})
onMounted(async () => {
  try {
    projects.value = await api.get<Project[]>('/api/agents/routines')
  } catch (e) {
    error.value = (e as Error).message
  }
})
async function save(remove = false) {
  if (!active.value || active.value.managed || busy.value) return
  const project = id.value
  busy.value = true
  error.value = message.value = ''
  try {
    projects.value = await api.put<Project[]>(
      '/api/agents/routines/' + encodeURIComponent(project),
      {
        routine: remove ? null : { trigger: trigger.value.trim(), token: token.value.trim() },
      },
    )
    if (project === id.value) {
      message.value = remove ? 'Routine entfernt.' : 'Routine gespeichert.'
      trigger.value = token.value = ''
      removing.value = false
    }
    emit('saved')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="mb-5" aria-label="KI-Verbindungen">
    <div data-tour="ai">
      <h2 class="font-display text-lg font-semibold">KI-Verbindungen</h2>
      <p class="mb-3 text-sm text-soft">
        Melde dich beim Anbieter an und erstelle dort einen API-Schlüssel. Füge ihn hier ein und
        speichere ihn. Die Anmeldung allein gibt Soloops noch keinen Zugriff.
      </p>
    </div>
    <div class="grid gap-x-3 xl:grid-cols-3">
      <SettingsForm
        v-for="provider in providers"
        :key="provider.group"
        :title="provider.title"
        :group="provider.group"
        :model-provider="provider.modelProvider"
        :columns="1"
        show-key-status
        @saved="emit('saved')"
      >
        <template #setup>
          <a
            class="btn-primary mb-3 w-full"
            :href="provider.url"
            target="_blank"
            rel="noopener noreferrer"
            @click="openPortal($event, provider)"
            >Bei {{ provider.name }} anmelden ↗</a
          >
          <p v-if="provider.modelProvider === 'grok'" class="mb-3 text-xs text-soft">
            Du nutzt Grok Bot? In der Schaltzentrale kannst du dein Ziel für den Bot kopieren. Für
            automatische Modellaufrufe brauchst du einen API-Schlüssel.
          </p>
          <p v-if="fallback === provider.url" role="status" class="mb-3 text-xs text-soft">
            Falls sich kein Fenster öffnet, kopiere diese Adresse in deinen Browser.
            <input
              class="input mt-1"
              readonly
              :value="provider.url"
              :aria-label="'Adresse für ' + provider.name"
              @focus="($event.target as HTMLInputElement).select()"
            />
          </p>
        </template>
      </SettingsForm>
    </div>
    <section class="card">
      <h3 class="font-semibold text-sm">Claude Code · Repository-Routine</h3>
      <p class="mt-1 mb-3 text-xs text-soft">
        Optional für Codeänderungen. Wähle das Projekt und hinterlege die Trigger-ID und das
        zugehörige Token einer bestehenden Claude-Code-Routine für dieses Repository. Die Freigabe
        erfolgt pro Ziel.
      </p>
      <form @submit.prevent="save()">
        <fieldset :disabled="busy" class="grid gap-3 md:grid-cols-3">
          <label class="text-sm"
            >Projekt
            <select v-model="id" class="input mt-1">
              <option value="">Projekt wählen …</option>
              <option v-for="p in projects" :key="p.id" :value="p.id">
                {{ p.key }} · {{ p.name }}{{ p.trigger ? ' ✓' : '' }}
              </option>
            </select>
          </label>
          <template v-if="active && !active.managed">
            <label class="text-sm"
              >Trigger-ID
              <input
                v-model="trigger"
                class="input mt-1"
                required
                pattern="trig_[a-zA-Z0-9]+"
                maxlength="256"
                placeholder="trig_…"
                autocomplete="off"
              />
            </label>
            <label class="text-sm"
              >Trigger-Token
              <input
                v-model="token"
                class="input mt-1"
                type="password"
                required
                minlength="12"
                maxlength="4096"
                autocomplete="new-password"
              />
            </label>
          </template>
        </fieldset>
        <p v-if="active?.trigger" class="mt-3 text-sm break-all">
          Hinterlegt · {{ active.trigger }} {{ active.managed ? '· Auf dem Server verwaltet' : '' }}
        </p>
        <div v-if="active && !active.managed" class="mt-3 flex flex-wrap gap-2">
          <button type="submit" class="btn-primary" :disabled="busy">
            {{ active.trigger ? 'Routine ersetzen' : 'Routine speichern' }}
          </button>
          <button
            v-if="active.trigger"
            type="button"
            class="btn-ghost"
            :disabled="busy"
            @click="removing ? save(true) : (removing = true)"
          >
            {{ removing ? 'Entfernen bestätigen' : 'Routine entfernen' }}
          </button>
          <button v-if="removing" type="button" class="btn-xs" @click="removing = false">
            Abbrechen
          </button>
        </div>
      </form>
      <p v-if="error" role="alert" class="mt-2 text-sm text-bad">{{ error }}</p>
      <p v-if="message" role="status" class="mt-2 text-sm text-good">{{ message }}</p>
    </section>
  </section>
</template>
