<script setup lang="ts">
import { agentLabels } from '@soloops/shared'
import type { Result } from '@/lib/agentFlow'

/**
 * Where the work ended up. Text lives in soloops, code in the repository the
 * hand-off was given — the list says which, and links there.
 */
defineProps<{ results: Result[]; more: boolean }>()
defineEmits<{ inspect: [id: string] }>()
function when(s: string) {
  return new Date(s).toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}
</script>
<template>
  <div>
    <ul v-if="results.length" class="overflow-hidden rounded-xl border border-line bg-raised">
      <li
        v-for="r in results"
        :key="r.id"
        class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3 last:border-b-0"
      >
        <span class="badge" :class="r.kind === 'code' ? 'badge-ink' : ''">{{
          r.kind === 'code' ? 'Code' : 'Text'
        }}</span>
        <div class="min-w-0 flex-1 basis-64">
          <b class="block break-words text-sm">{{ r.title }}</b>
          <p class="text-xs text-soft">{{ r.place }}</p>
          <p v-if="r.state === 'HANDOFF'" class="text-xs text-soft">
            soloops sieht nicht, wann die Sitzung fertig ist. Öffne sie, bevor du abnimmst.
          </p>
          <p class="text-xs text-muted">
            <template v-if="r.goal">Ziel · {{ r.goal }} · </template
            ><template v-if="r.model">{{ r.model }} · </template>{{ when(r.updatedAt) }}
          </p>
        </div>
        <span
          class="badge"
          :class="{
            'badge-good': r.state === 'ACCEPTED',
            'badge-acid': r.state === 'REVIEW',
            'badge-warn': r.state === 'HANDOFF',
          }"
          >{{ agentLabels[r.state] }}</span
        >
        <div class="flex flex-wrap items-center gap-2">
          <a
            v-if="r.link"
            class="btn-xs"
            :href="r.link"
            target="_blank"
            rel="noopener noreferrer"
            :aria-label="'Claude-Code-Sitzung zu ' + r.title + ' öffnen'"
            >Sitzung öffnen ↗</a
          >
          <RouterLink
            v-if="r.taskId"
            class="btn-xs"
            :to="{ path: '/tasks', query: { task: r.taskId } }"
            :aria-label="'Board-Ticket zu ' + r.title"
            >Board-Ticket</RouterLink
          >
          <button
            :class="r.state === 'ACCEPTED' ? 'btn-xs' : 'btn-primary'"
            :aria-label="
              (r.state === 'ACCEPTED' ? 'Ergebnis öffnen: ' : 'Ergebnis prüfen: ') + r.title
            "
            @click="$emit('inspect', r.id)"
          >
            {{ r.state === 'ACCEPTED' ? 'Öffnen' : 'Prüfen und abnehmen' }}
          </button>
        </div>
      </li>
    </ul>
    <p
      v-else
      class="rounded-xl border border-dashed border-line-strong px-4 py-8 text-center text-sm text-soft"
    >
      Noch keine Ergebnisse. Sobald ein Ticket fertig ist, steht es hier mit seinem Ablageort.
    </p>
    <p v-if="more" class="mt-2 text-xs text-soft">
      Ergebnisse aus den geladenen Aufträgen. Ältere erscheinen über „Mehr anzeigen“ bei den Zielen.
    </p>
  </div>
</template>
