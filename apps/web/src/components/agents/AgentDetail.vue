<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { agentLabels, providerNames, type AgentAction, type RunDetail } from '@soloops/shared'
import { api } from '@/api'
const props = defineProps<{ run: RunDetail; project?: string }>()
const emit = defineEmits<{ close: []; refresh: [] }>()
const dialog = ref<HTMLDialogElement>()
const busy = ref(false)
const error = ref('')
const closeTask = ref(false)
const confirmRetry = ref(false)
const canAccept = computed(() => ['REVIEW', 'HANDOFF'].includes(props.run.state))
const canStop = computed(() =>
  ['DRAFT', 'QUEUED', 'RUNNING', 'REVIEW', 'FAILED'].includes(props.run.state),
)
const role = ['Entwurf', 'Prüfung', 'Überarbeitung']
function when(s: string) {
  return new Date(s).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'medium' })
}
onMounted(() => dialog.value?.showModal())
async function act(action: AgentAction) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await api.post('/api/agents/' + props.run.id + '/action', {
      action,
      closeTask: closeTask.value && action === 'accept',
    })
    confirmRetry.value = false
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
    emit('refresh')
  }
}
</script>
<template>
  <dialog ref="dialog" class="journal" aria-label="Auftragsverlauf" @cancel.prevent="emit('close')">
    <div class="space-y-5">
      <div class="flex items-center justify-between gap-3">
        <span class="eyebrow-muted">{{ project || 'Ohne Projekt' }}</span>
        <button class="btn-xs" @click="emit('close')">Schließen ×</button>
      </div>
      <div>
        <h2 class="display-lg">{{ run.title }}</h2>
        <div class="mt-3 flex flex-wrap items-center gap-3 text-xs">
          <b class="badge badge-blue">{{ agentLabels[run.state] }}</b
          >{{ when(run.createdAt) }} · Versuch {{ run.attempt }} / 3
          <RouterLink
            v-if="run.taskId"
            class="underline"
            :to="{ path: '/tasks', query: { task: run.taskId } }"
            >Zum Ticket →</RouterLink
          >
        </div>
      </div>
      <section class="border-y border-line py-4">
        <p class="eyebrow mb-2">Auftrag</p>
        <p class="text-sm whitespace-pre-wrap">{{ run.brief }}</p>
        <p class="mt-3 text-sm font-semibold">
          SoloOps → {{ run.plan.map((p) => providerNames[p]).join(' → SoloOps → ') }} → SoloOps
        </p>
        <p v-if="['DRAFT', 'FAILED'].includes(run.state)" class="mt-2 text-xs text-soft">
          {{
            run.plan[0] === 'code'
              ? 'Startet eine externe Sitzung mit Repository-Zugriff.'
              : 'Jeder Schritt erhält Titel, Auftrag und alle bisherigen Antworten in diesem Ablauf.'
          }}
          Kosten sind möglich.
        </p>
      </section>
      <div v-if="run.state === 'QUEUED'" class="text-sm">
        Wartet auf den nächsten freien Worker.
      </div>
      <article v-for="step in run.steps" :key="step.id" class="border-l-2 border-ink pl-4">
        <div class="flex flex-wrap items-center gap-2">
          <span class="eyebrow-muted">0{{ step.position + 1 }}</span
          ><b>{{ providerNames[step.provider] }}</b>
          <span class="text-sm text-soft"
            >{{ step.provider === 'code' ? 'Übergabe' : role[step.position] }} ·
            {{ step.model }}</span
          >
        </div>
        <p class="my-2 text-xs text-muted">
          {{ when(step.startedAt) }} · Versuch {{ step.attempt }}
          <template v-if="step.endedAt">
            ·
            {{ ((Date.parse(step.endedAt) - Date.parse(step.startedAt)) / 1000).toFixed(1) }}
            s</template
          >
          <template v-if="step.inputTokens != null || step.outputTokens != null">
            · {{ step.inputTokens ?? '–' }} rein / {{ step.outputTokens ?? '–' }} raus
            (Tokens)</template
          >
        </p>
        <details>
          <summary>SoloOps → {{ providerNames[step.provider] }} · Anfrage</summary>
          <pre>{{ step.request }}</pre>
        </details>
        <p v-if="step.error" class="text-sm text-bad">{{ step.error }}</p>
        <template v-else-if="step.response">
          <a
            v-if="step.provider === 'code'"
            class="btn-primary mt-3"
            :href="step.response"
            target="_blank"
            rel="noopener noreferrer"
            >Claude-Code-Sitzung öffnen →</a
          >
          <details v-else open>
            <summary>{{ providerNames[step.provider] }} → SoloOps · Antwort</summary>
            <pre>{{ step.response }}</pre>
          </details>
        </template>
        <p v-else class="mt-2 text-sm">Noch keine Antwort.</p>
      </article>
      <p v-if="run.state === 'HANDOFF'" class="text-sm">
        Übergabe bestätigt. Prüfe Änderungen und Tests in der externen Sitzung, bevor du abnimmst.
        SoloOps führt keinen Merge aus.
      </p>
      <p v-if="run.error && run.error !== run.steps.at(-1)?.error" class="text-bad text-sm">
        {{ run.error }}
      </p>
      <p v-if="run.state === 'RUNNING'" class="text-sm">
        Ein Stopp verhindert den nächsten Schritt. Bereits übermittelte Anfragen können
        weiterlaufen.
      </p>
      <p v-if="confirmRetry" class="text-sm text-warn">
        Der Anbieter kann die letzte Anfrage bereits ausgeführt haben. Prüfe das vor dem erneuten
        Versand. Erfolgreiche Schritte bleiben erhalten.
      </p>
      <p v-if="error" role="alert" class="text-sm text-bad">{{ error }}</p>
    </div>
    <footer
      v-if="canStop || canAccept"
      class="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-line bg-raised py-4 mt-5"
    >
      <label v-if="run.taskId && canAccept" class="text-sm flex items-center gap-2"
        ><input v-model="closeTask" type="checkbox" />Ticket abschließen</label
      >
      <div class="ml-auto flex flex-wrap gap-2">
        <button v-if="canStop" class="btn-ghost" :disabled="busy" @click="act('stop')">
          {{ run.state === 'REVIEW' ? 'Verwerfen' : 'Stoppen' }}
        </button>
        <button
          v-if="run.state === 'DRAFT'"
          class="btn-acid"
          :disabled="busy"
          @click="act('start')"
        >
          Jetzt starten →
        </button>
        <button
          v-if="run.state === 'FAILED' && run.attempt < 3"
          class="btn-primary"
          :disabled="busy"
          @click="confirmRetry ? act('retry') : (confirmRetry = true)"
        >
          {{ confirmRetry ? 'Erneut senden' : 'Wiederholen' }}
        </button>
        <button v-if="canAccept" class="btn-acid" :disabled="busy" @click="act('accept')">
          Abnehmen ✓
        </button>
      </div>
    </footer>
  </dialog>
</template>
<style scoped>
.journal {
  margin: 0 0 0 auto;
  max-width: 100%;
  width: 680px;
  height: 100dvh;
  max-height: 100dvh;
  overflow-y: auto;
  background: var(--color-raised);
  color: var(--color-ink);
  padding: clamp(16px, 3vw, 32px);
  padding-bottom: 0;
  overflow-wrap: anywhere;
}
.journal::backdrop {
  background: #17171470;
}
summary {
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  padding: 7px 0;
}
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: inherit;
  font-size: 14px;
  line-height: 1.55;
  background: var(--color-paper);
  padding: 14px;
  max-height: 50vh;
  overflow: auto;
}
</style>
