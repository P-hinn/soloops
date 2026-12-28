<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ago } from '@/lib/agentFlow'
import {
  asking,
  localStatus,
  working,
  type LocalSnapshot,
  type LocalSummary,
} from '@/lib/localAgents'

/**
 * Other AI tools on this Mac, read by the macOS app.
 *
 * A browser cannot look at the machine it runs on, so outside the app this
 * panel explains where the view comes from instead of staying empty.
 */
const emit = defineEmits<{ summary: [value: LocalSummary] }>()
const bridge = window.__TAURI__?.core
const key = 'soloops.agents.browsers'
const snapshot = ref<LocalSnapshot>()
const outdated = ref(false)
/** The app knows the question and could not answer it. */
const failure = ref('')
const browsers = ref(false)
try {
  browsers.value = localStorage.getItem(key) === '1'
} catch {
  // Private windows may refuse storage. The switch then starts off.
}
const now = ref(Date.now())
const sessions = computed(() => snapshot.value?.sessions ?? [])
const count = computed(() => working(snapshot.value))
const waiting = computed(() => asking(snapshot.value))
/**
 * A source that reports who is working could not be read. Without it "nobody
 * is working" is a guess, unless another source already shows somebody.
 */
const blind = computed(
  () =>
    snapshot.value?.sources.some(
      (s) => (s.key === 't3' || s.key === 'claude-code') && s.state === 'error',
    ) ?? false,
)
const summary = computed<LocalSummary>(() => ({
  known:
    !!bridge &&
    !outdated.value &&
    !failure.value &&
    !!snapshot.value &&
    (count.value > 0 || !blind.value),
  busy: count.value,
  waiting: waiting.value,
  reason: !bridge
    ? 'nur in der Mac-App'
    : outdated.value
      ? 'App aktualisieren'
      : failure.value
        ? 'Abfrage fehlgeschlagen'
        : blind.value
          ? 'Quelle nicht lesbar'
          : 'wird geprüft',
}))
watch(summary, (value) => emit('summary', value), { immediate: true })

let timer: ReturnType<typeof setTimeout>
let alive = true
let round = 0
/** Asking two browsers for their tabs costs more than reading two files. */
const pause = () => (browsers.value ? 12000 : 5000)
async function scan() {
  if (!bridge) return
  const current = ++round
  clearTimeout(timer)
  // Nobody is looking: a hidden window keeps its last picture.
  if (document.hidden) {
    timer = setTimeout(() => void scan(), pause())
    return
  }
  try {
    const result = await bridge.invoke<LocalSnapshot>('local_agents', { browsers: browsers.value })
    if (!alive || current !== round) return
    snapshot.value = result
    outdated.value = false
    failure.value = ''
  } catch (e) {
    if (!alive || current !== round) return
    const message = e instanceof Error ? e.message : String(e)
    // An app built before this command existed neither knows nor allows it.
    // Anything else is this app failing to look, which an update won't fix.
    if (/not found|not allowed|unknown command/i.test(message)) outdated.value = true
    else failure.value = message
  } finally {
    now.value = Date.now()
    if (alive && current === round) timer = setTimeout(() => void scan(), pause())
  }
}
watch(browsers, (on) => {
  try {
    localStorage.setItem(key, on ? '1' : '0')
  } catch {
    // Not stored, still applied for this visit.
  }
  void scan()
})
const wake = () => {
  if (!document.hidden) void scan()
}
onMounted(() => {
  document.addEventListener('visibilitychange', wake)
  void scan()
})
onUnmounted(() => {
  alive = false
  clearTimeout(timer)
  document.removeEventListener('visibilitychange', wake)
})
</script>
<template>
  <section aria-labelledby="local-title" class="rounded-xl border border-line bg-raised">
    <header class="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
      <h3 id="local-title" class="font-display font-semibold">Auf diesem Mac</h3>
      <span v-if="snapshot && !failure" class="text-xs text-soft" aria-live="polite">
        {{
          (count
            ? count === 1
              ? '1 Agent arbeitet'
              : count + ' Agenten arbeiten'
            : blind
              ? 'Nicht alles lesbar'
              : 'Gerade arbeitet keiner') +
          (waiting ? ' · ' + (waiting === 1 ? '1 wartet' : waiting + ' warten') + ' auf dich' : '')
        }}
      </span>
      <label v-if="bridge && !outdated" class="ml-auto flex items-center gap-2 text-xs text-soft">
        <input v-model="browsers" type="checkbox" />Browser-Tabs einbeziehen
      </label>
    </header>

    <div v-if="!bridge" class="p-4 text-sm">
      <p class="font-semibold">Nur in der Mac-App sichtbar</p>
      <p class="mt-1 text-soft">
        Ein Browser darf nicht nachsehen, was auf deinem Mac läuft. Öffne soloops in der Mac-App,
        dann stehen hier laufende T3-Code-Threads, Claude-Code-Sitzungen, die Claude-App, Grok Bot
        und auf Wunsch die Chat-Tabs in Chrome und Safari.
      </p>
    </div>
    <div v-else-if="outdated" role="status" class="p-4 text-sm">
      <p class="font-semibold">Diese Version der Mac-App kann das noch nicht</p>
      <p class="mt-1 text-soft">
        Installiere die aktuelle soloops-App. Danach erscheinen hier die Agenten, die außerhalb von
        soloops arbeiten.
      </p>
    </div>
    <div v-else-if="failure" role="status" class="p-4 text-sm">
      <p class="font-semibold">Die Mac-App konnte gerade nicht nachsehen</p>
      <p class="mt-1 break-words text-soft">{{ failure }}</p>
    </div>
    <p v-else-if="!snapshot" class="p-4 text-sm text-soft">Sehe nach …</p>
    <template v-else>
      <ul v-if="sessions.length" class="divide-y divide-line">
        <li
          v-for="(s, i) in sessions"
          :key="s.source + s.tool + s.title + i"
          class="flex items-start gap-3 px-4 py-2.5"
        >
          <span class="dot mt-1.5" :class="s.status" aria-hidden="true" />
          <span class="min-w-0 flex-1">
            <!-- An app has no title of its own: its name is the line to read. -->
            <b class="block truncate text-sm">{{ s.source === 'app' ? s.tool : s.title }}</b>
            <small class="block truncate text-muted">{{
              s.source === 'app'
                ? 'App ist geöffnet · Inhalt liegt beim Anbieter'
                : s.tool + (s.place ? ' · ' + s.place : '')
            }}</small>
          </span>
          <span class="shrink-0 text-right text-xs">
            <b
              class="badge"
              :class="{
                'badge-blue': s.status === 'busy',
                'badge-warn': s.status === 'waiting',
              }"
              >{{ localStatus[s.status] }}</b
            >
            <small v-if="s.since" class="mt-0.5 block text-muted tabular-nums">{{
              ago(s.since, now)
            }}</small>
          </span>
        </li>
      </ul>
      <p v-else class="p-4 text-sm text-soft">
        Gerade ist kein Agent und keine KI-App auf diesem Mac geöffnet.
      </p>
      <details class="border-t border-line px-4 py-2 text-xs text-soft">
        <summary>Was hier sichtbar ist und was nicht</summary>
        <ul class="mt-2 space-y-1.5">
          <li v-for="source in snapshot.sources" :key="source.key">
            <b
              class="text-ink"
              :class="{ 'text-bad': source.state === 'error', 'text-muted': source.state !== 'ok' }"
              >{{ source.name }}</b
            >
            · {{ source.note }}
          </li>
        </ul>
        <p class="mt-2">
          soloops liest nur Titel, Ordner und Status aus den lokalen Listen dieser Programme. Nichts
          davon wird gespeichert oder an den Server gesendet. Browser-Tabs fragt macOS beim ersten
          Mal ausdrücklich ab.
        </p>
      </details>
    </template>
  </section>
</template>
<style scoped>
.dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 100%;
  background: var(--color-line-strong);
}
.dot.busy {
  background: var(--color-blue);
  animation: pulse 1.6s ease-in-out infinite;
}
.dot.waiting {
  background: var(--color-warn);
}
.dot.idle {
  background: var(--color-good);
}
@keyframes pulse {
  50% {
    box-shadow: 0 0 0 5px rgb(56 84 189 / 0.18);
  }
}
@media (prefers-reduced-motion: reduce) {
  .dot.busy {
    animation: none;
  }
}
</style>
