<script setup lang="ts">
import { computed } from 'vue'
import { providerNames, resourceNames } from '@soloops/shared'
import { flowSteps, headline, isPartial, usageOf, type Group } from '@/lib/agentFlow'

/**
 * One goal: where it stands, whose turn it is, and — opened — every model call
 * that is planned or has happened, in order.
 */
const props = defineProps<{
  group: Group
  project?: string
  open: boolean
  fresh: boolean
}>()
defineEmits<{ inspect: [id: string]; toggle: [] }>()

const line = computed(() => headline(props.group))
const steps = computed(() => flowSteps(props.group))
const usage = computed(() => usageOf(steps.value))
/** Some rows of this goal are not loaded, so nothing is counted from them. */
const partial = computed(() => isPartial(props.group))
const progress = computed(() => {
  if (props.group.goal?.progress) return props.group.goal.progress
  const tickets = props.group.tickets
  if (partial.value || tickets.length < 2) return undefined
  return {
    total: tickets.length,
    ready: tickets.filter((t) => ['ACCEPTED', 'REVIEW', 'HANDOFF'].includes(t.state)).length,
  }
})
const updated = computed(() => {
  const rows = props.group.goal ? [props.group.goal, ...props.group.tickets] : props.group.tickets
  const latest = rows
    .map((r) => r.updatedAt)
    .sort()
    .at(-1)
  return latest
    ? new Date(latest).toLocaleString('de-DE', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''
})
const planFailed = computed(() => steps.value[0]?.state === 'FAILED' && steps.value[0].planning)
</script>
<template>
  <article
    class="overflow-hidden rounded-xl border bg-raised"
    :class="fresh ? 'border-ink' : 'border-line'"
  >
    <header class="flex flex-wrap items-start gap-x-4 gap-y-3 p-4">
      <span class="dot mt-1.5" :class="line.tone" aria-hidden="true" />
      <div class="min-w-0 flex-1 basis-64">
        <h3 class="font-semibold break-words">{{ group.title }}</h3>
        <p
          class="mt-0.5 text-sm"
          :class="{
            'text-bad': line.tone === 'failed',
            'text-blue': line.tone === 'running',
            'font-medium text-ink': line.tone === 'review',
            'text-soft': ['waiting', 'done', 'stopped', 'draft'].includes(line.tone),
          }"
        >
          {{ line.text }}
        </p>
        <p class="mt-1 text-xs text-muted">
          {{ project || 'Ohne Projekt' }}<template v-if="updated"> · {{ updated }}</template>
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span
          v-if="progress"
          class="text-xs tabular-nums"
          :title="progress.ready + ' von ' + progress.total + ' Tickets haben ein Ergebnis'"
          >{{ progress.ready }} / {{ progress.total }} Ergebnisse</span
        >
        <button v-if="group.goal" class="btn-xs" @click="$emit('inspect', group.id)">
          Plan ansehen
        </button>
        <button class="btn-xs" :aria-expanded="open" @click="$emit('toggle')">
          {{ open ? 'Ablauf verbergen' : 'Ablauf zeigen' }}
        </button>
      </div>
    </header>
    <div v-if="group.tickets.length > 1" class="flex gap-1 px-4 pb-3" aria-hidden="true">
      <i
        v-for="t in group.tickets"
        :key="t.id"
        class="bar"
        :class="t.state.toLowerCase()"
        :title="t.title"
      />
    </div>
    <section v-if="open" aria-label="Ablauf des Auftrags" class="border-t border-line">
      <div class="flow p-4">
        <ol class="grid gap-4">
          <li
            v-for="(step, i) in steps"
            :key="step.id + '-' + step.position"
            class="relative min-w-0"
          >
            <button
              type="button"
              class="flex h-full w-full flex-col items-start gap-2 rounded-lg border bg-raised p-3 text-left text-sm hover:border-ink"
              :class="
                step.state === 'RUNNING'
                  ? 'border-blue ring-1 ring-blue'
                  : step.state === 'FAILED'
                    ? 'border-bad'
                    : step.state === 'QUEUED'
                      ? 'border-dashed border-line-strong'
                      : 'border-line-strong'
              "
              @click="$emit('inspect', step.id)"
            >
              <span class="flex w-full flex-wrap items-center justify-between gap-1">
                <span class="text-xs text-muted">{{ String(i + 1).padStart(2, '0') }}</span>
                <span
                  class="badge"
                  :class="{
                    'badge-bad': step.state === 'FAILED',
                    'badge-blue': step.state === 'RUNNING',
                    'badge-good': step.state === 'ACCEPTED',
                    'badge-acid': step.state === 'REVIEW',
                    'badge-warn': step.state === 'HANDOFF',
                  }"
                  >{{ step.label }}</span
                >
              </span>
              <b class="break-words">{{ step.title }}</b>
              <span
                v-for="source in step.sources"
                :key="source"
                class="rounded bg-paper-2 px-2 py-1 text-xs"
                >{{ resourceNames[source] }} · {{ step.last ? 'abgerufen' : 'geplant' }}</span
              >
              <span class="mt-auto block w-full border-t border-line pt-2">
                {{ providerNames[step.provider] }}
                <small class="block break-all text-muted">{{
                  step.last?.model ??
                  (step.state === 'STOPPED'
                    ? 'Nicht gestartet'
                    : ['QUEUED', 'DRAFT'].includes(step.state)
                      ? 'Geplant'
                      : '')
                }}</small>
              </span>
              <small v-if="step.trace.length > 1" class="text-soft"
                >{{ step.trace.length }} Versuche</small
              >
            </button>
          </li>
        </ol>
      </div>
      <div
        class="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-3 text-xs text-soft"
        aria-live="polite"
      >
        <span v-if="partial">Ausschnitt · nicht alle Tickets dieses Ziels sind geladen</span>
        <span>{{ usage.calls }} {{ usage.calls === 1 ? 'Aufruf' : 'Aufrufe' }}</span>
        <span v-if="usage.reported"
          >{{ usage.tokens.toLocaleString('de-DE') }} gemeldete Tokens{{
            usage.reported < usage.calls ? ' · unvollständig' : ''
          }}</span
        >
        <span v-else-if="usage.calls">Tokenverbrauch unbekannt</span>
        <span v-if="planFailed" class="text-bad"
          >Planung fehlgeschlagen · keine Tickets gestartet</span
        >
        <span
          v-else-if="
            steps.some((s) => s.state === 'FAILED') && steps.some((s) => s.state === 'QUEUED')
          "
          >Folgeschritte warten auf die Fehlerbehebung.</span
        >
        <span class="ml-auto">Karte anklicken für Auftrag, Antwort und Verlauf.</span>
      </div>
    </section>
  </article>
</template>
<style scoped>
.dot {
  width: 10px;
  height: 10px;
  flex: none;
  border-radius: 100%;
  background: var(--color-line-strong);
}
.dot.running {
  background: var(--color-blue);
  animation: pulse 1.6s ease-in-out infinite;
}
.dot.review {
  background: var(--color-acid);
  outline: 1px solid var(--color-ink);
}
.dot.failed {
  background: var(--color-bad);
}
.dot.waiting {
  background: var(--color-warn);
}
.dot.done {
  background: var(--color-good);
}
@keyframes pulse {
  50% {
    box-shadow: 0 0 0 5px rgb(56 84 189 / 0.18);
  }
}
.bar {
  height: 4px;
  flex: 1;
  border-radius: 2px;
  background: var(--color-line);
}
.bar.accepted {
  background: var(--color-good);
}
.bar.review,
.bar.handoff {
  background: var(--color-ink);
}
.bar.running {
  background: var(--color-blue);
}
.bar.failed {
  background: var(--color-bad);
}
.flow {
  container-type: inline-size;
  background: radial-gradient(var(--color-line) 0.8px, transparent 1px) 0 0/14px 14px
    var(--color-paper);
}
li + li::before {
  content: '↓';
  position: absolute;
  top: -16px;
  left: 50%;
  line-height: 16px;
  color: var(--color-soft);
}
/* Side by side once there is room, wrapping instead of squeezing: a goal with
   reviews can have a dozen steps. */
@container (min-width: 520px) {
  ol {
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  }
  li + li::before {
    content: '→';
    top: 50%;
    left: -16px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .dot.running {
    animation: none;
  }
}
</style>
