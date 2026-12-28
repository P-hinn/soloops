<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { agentLabels, providerNames, type AgentAction, type RunDetail } from '@soloops/shared'
import { api } from '@/api'
const props = defineProps<{ run: RunDetail; project?: string }>()
const emit = defineEmits<{ close: []; refresh: [] }>()
const dialog = ref<HTMLDialogElement>()
const busy = ref(false)
const error = ref('')
const closeTask = ref(!!props.run.goalId)
const confirmRetry = ref(false)
const canAccept = computed(() => ['REVIEW', 'HANDOFF'].includes(props.run.state))
const canStop = computed(() =>
  ['DRAFT', 'QUEUED', 'RUNNING', 'REVIEW', 'FAILED'].includes(props.run.state),
)
const failure = computed(() =>
  props.run.error === 'Antwort abgebrochen oder unvollständig. Auftrag eingrenzen.'
    ? 'Die Antwort war unvollständig oder wurde abgelehnt. Der genaue Grund wurde bei diesem Versuch nicht gespeichert.'
    : props.run.error,
)
/**
 * The outcome, once the assignment is past its last step. It goes to the top:
 * someone opening a finished ticket wants the answer, not the trace.
 */
const outcome = computed(() =>
  props.run.goalIndex !== 0 && ['REVIEW', 'HANDOFF', 'ACCEPTED'].includes(props.run.state)
    ? props.run.steps.filter((s) => s.response && !s.error).at(-1)
    : undefined,
)
// The macOS app shows this page in a web view that has no download handling,
// so the button would do nothing there. Copying works in both.
const canDownload = !window.__TAURI__
const copied = ref('')
async function copy() {
  try {
    await navigator.clipboard.writeText(outcome.value?.response ?? '')
    copied.value = 'Kopiert.'
  } catch {
    copied.value = 'Kopieren nicht möglich. Markiere den Text und kopiere ihn von Hand.'
  }
}
function download() {
  const name =
    props.run.title
      .toLowerCase()
      .replace(/[^a-z0-9äöüß]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'ergebnis'
  const url = URL.createObjectURL(
    new Blob([`# ${props.run.title}\n\n${outcome.value?.response ?? ''}\n`], {
      type: 'text/markdown;charset=utf-8',
    }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = name + '.md'
  link.click()
  // Safari reads the address after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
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
          <b class="badge" :class="run.state === 'FAILED' ? 'badge-bad' : 'badge-blue'">{{
            run.goalIndex === 0 && run.state === 'ACCEPTED'
              ? 'Plan erstellt'
              : agentLabels[run.state]
          }}</b
          >{{ when(run.createdAt) }} · Versuch {{ run.attempt }} / 3
          <RouterLink
            v-if="run.taskId"
            class="underline"
            :to="{ path: '/tasks', query: { task: run.taskId } }"
            >Zum Ticket →</RouterLink
          >
        </div>
      </div>
      <div v-if="failure" role="alert" class="rounded-lg bg-bad/10 p-3 text-sm text-bad">
        <p v-if="run.goalIndex === 0" class="font-semibold">
          Planung fehlgeschlagen · Keine Tickets erstellt
        </p>
        {{ failure }}
        <p v-if="failure.includes('Ausgabelimit')" class="mt-1">
          Das Limit gilt für diese einzelne Antwort. Beim Wiederholen passt Soloops das Budget
          innerhalb der Modellgrenze an. Zusätzliche API-Kosten sind möglich.
        </p>
      </div>
      <section v-if="outcome" aria-label="Ergebnis" class="rounded-xl border border-ink p-4">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="font-semibold">Ergebnis</h3>
          <span class="text-xs text-soft"
            >{{ providerNames[outcome.provider] }} · {{ outcome.model }}</span
          >
          <div v-if="outcome.provider !== 'code'" class="ml-auto flex gap-2">
            <button class="btn-xs" @click="copy">Kopieren</button>
            <button v-if="canDownload" class="btn-xs" @click="download">Als Datei laden</button>
          </div>
        </div>
        <template v-if="outcome.provider === 'code'">
          <a
            class="btn-primary mt-3"
            :href="outcome.response!"
            target="_blank"
            rel="noopener noreferrer"
            >Claude-Code-Sitzung öffnen →</a
          >
          <p class="mt-3 text-sm text-soft">
            Die Änderungen entstehen dort, als Branch oder Pull Request im verbundenen Repository.
            In soloops liegt kein Code. Merge und Deployment bleiben bei dir.
          </p>
        </template>
        <template v-else>
          <pre class="mt-3">{{ outcome.response }}</pre>
          <p class="mt-2 text-xs text-soft">
            Liegt verschlüsselt in soloops{{
              run.taskId ? ' und ist mit dem Board-Ticket verknüpft' : ''
            }}. Antworten werden als reiner Text angezeigt.
          </p>
        </template>
        <p v-if="copied" role="status" class="mt-2 text-xs">{{ copied }}</p>
      </section>
      <section class="border-y border-line py-4">
        <p v-if="run.goal" class="mb-3 text-sm text-muted">Ziel · {{ run.goal.title }}</p>
        <p class="eyebrow mb-2">{{ run.goalIndex === 0 ? 'Ziel und Kontext' : 'Auftrag' }}</p>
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
      <ol v-if="run.tickets?.length" class="space-y-4">
        <li
          v-for="(ticket, index) in run.tickets"
          :key="ticket.id"
          class="border-l-2 border-line-strong pl-4"
        >
          <h3 class="font-semibold">{{ index + 1 }} · {{ ticket.title }}</h3>
          <p class="text-xs text-soft">
            {{ ticket.plan.map((p) => providerNames[p]).join(' → ') }} ·
            {{ agentLabels[ticket.state] }}
          </p>
          <p class="mt-2 text-sm whitespace-pre-wrap">{{ ticket.brief }}</p>
        </li>
      </ol>
      <div v-if="run.state === 'QUEUED'" class="text-sm">
        {{
          run.goalIndex && run.goalIndex > 1
            ? 'Startet, sobald die vorherigen Tickets Ergebnisse geliefert haben und ein Worker frei ist.'
            : 'Wartet auf den nächsten freien Worker.'
        }}
      </div>
      <h3 v-if="run.steps.length" class="eyebrow">So ist es entstanden</h3>
      <article v-for="step in run.steps" :key="step.id" class="border-l-2 border-ink pl-4">
        <div class="flex flex-wrap items-center gap-2">
          <span class="eyebrow-muted">0{{ step.position + 1 }}</span
          ><b>{{ providerNames[step.provider] }}</b>
          <span class="text-sm text-soft"
            >{{
              run.goalIndex === 0
                ? 'Planung'
                : step.provider === 'code'
                  ? 'Übergabe'
                  : run.goalId && run.plan.length === 1
                    ? 'Ticket ' + run.goalIndex
                    : role[step.position]
            }}
            · {{ step.model }}</span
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
          <template v-if="step.outputLimit">
            · Ausgabelimit {{ step.outputLimit.toLocaleString('de-DE') }} Tokens</template
          >
        </p>
        <details>
          <summary>SoloOps → {{ providerNames[step.provider] }} · Anfrage</summary>
          <pre>{{ step.request }}</pre>
        </details>
        <template v-if="step.error">
          <p
            v-if="step.error !== run.error || step.attempt !== run.attempt"
            class="text-sm text-bad"
          >
            {{ step.error }}
          </p>
          <p
            v-if="step.inputTokens == null && step.outputTokens == null && step.provider !== 'code'"
            class="text-xs text-muted"
          >
            Tokenverbrauch unbekannt. Kosten sind möglich.
          </p>
        </template>
        <template v-else-if="step.response">
          <p v-if="step.id === outcome?.id && step.provider === 'code'" class="mt-2 text-sm">
            Sitzung gestartet. Der Link steht oben unter „Ergebnis“.
          </p>
          <a
            v-else-if="step.provider === 'code'"
            class="btn-primary mt-3"
            :href="step.response"
            target="_blank"
            rel="noopener noreferrer"
            >Claude-Code-Sitzung öffnen →</a
          >
          <details v-else :open="run.goalIndex !== 0 && step.id !== outcome?.id">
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
      <p v-if="run.state === 'RUNNING'" class="text-sm">
        Ein Stopp verhindert den nächsten Schritt. Bereits übermittelte Anfragen können
        weiterlaufen.
      </p>
      <p v-if="run.goalId && canStop" class="text-sm text-warn">
        Stoppen oder Verwerfen beendet auch ausstehende Folgetickets dieses Ziels.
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
