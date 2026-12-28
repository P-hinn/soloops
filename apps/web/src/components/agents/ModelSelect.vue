<script setup lang="ts">
import { computed, ref } from 'vue'
import { api } from '@/api'

const props = defineProps<{
  id: string
  provider: 'claude' | 'openai' | 'grok'
  configured: boolean
  keyEdited: boolean
  value: string
}>()
defineEmits<{ select: [value: string] }>()
const names: Record<string, string> = {
  'claude-opus-5-6': 'Claude Opus 5.6',
  'claude-sonnet-5-6': 'Claude Sonnet 5.6',
  'claude-haiku-5-5': 'Claude Haiku 5.5',
  'gpt-6.3-astra': 'GPT-6.3 Astra',
  'gpt-6.2-sol': 'GPT-6.2 Sol',
  'gpt-6.1-terra': 'GPT-6.1 Terra',
  'gpt-6-luna': 'GPT-6 Luna',
}
const examples = {
  claude: [
    'claude-opus-5-6',
    'claude-sonnet-5-6',
    'claude-haiku-5-5',
    'claude-opus-5',
    'claude-sonnet-4-6',
    'claude-haiku-4-5',
  ],
  openai: [
    'gpt-6.3-astra',
    'gpt-6.2-sol',
    'gpt-6.1-terra',
    'gpt-6-luna',
    'gpt-5-mini',
    'gpt-5',
    'gpt-5-nano',
  ],
  grok: ['grok-4.7', 'grok-4.6', 'grok-4-1-fast-reasoning'],
}
const models = ref<string[]>()
const loading = ref(false)
const error = ref('')
const choices = computed(() => {
  const preferred = examples[props.provider].filter(
    (id) => !models.value || models.value.includes(id),
  )
  return [...new Set([...preferred, props.value, ...(models.value ?? [])])].filter(Boolean)
})
async function refresh() {
  if (loading.value || !props.configured || props.keyEdited) return
  loading.value = true
  error.value = ''
  try {
    models.value = await api.get<string[]>('/api/agents/models/' + props.provider)
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    loading.value = false
  }
}
</script>
<template>
  <select
    :id="id"
    class="input"
    :value="value"
    @focus="!models && !error && refresh()"
    @change="$emit('select', ($event.target as HTMLSelectElement).value)"
  >
    <option v-for="name in choices" :key="name" :value="name">{{ names[name] ?? name }}</option>
  </select>
  <div class="mt-1 text-xs text-muted">
    <button
      v-if="configured && !keyEdited"
      type="button"
      class="underline"
      :disabled="loading"
      @click="refresh"
    >
      {{
        loading ? 'Lade Modelle …' : models ? 'Liste aktualisieren' : 'Modelle vom Anbieter laden'
      }}
    </button>
    <p v-if="!models">
      Vorschläge · Verfügbarkeit ungeprüft.
      <span v-if="!configured || keyEdited"
        >Für die Kontoliste zuerst den Schlüssel speichern.</span
      >
    </p>
    <p v-else-if="!models.includes(value)" class="text-warn">
      Der Anbieter listet deine aktuelle Auswahl nicht.
    </p>
    <p v-if="error" role="alert" class="text-bad">{{ error }}</p>
  </div>
</template>
