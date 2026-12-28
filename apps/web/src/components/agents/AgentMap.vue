<script setup lang="ts">
import { computed, ref } from 'vue'
import { providerNames, type AgentOverview, type AgentProvider } from '@soloops/shared'
const props = defineProps<{ info: AgentOverview; project: string }>()
defineEmits<{ compose: [provider: AgentProvider]; settings: [] }>()
const selected = ref<AgentProvider | 'api' | 'worker' | 'db' | 'redis'>('db')
const node = computed(() => props.info.providers.find((p) => p.key === selected.value))
const icons = {
  api: 'M3 4H21V10H3ZM3 14H21V20H3ZM6 7H8M6 17H8',
  db: 'M4 6C4 1 20 1 20 6C20 11 4 11 4 6V18C4 23 20 23 20 18V6M4 12C4 17 20 17 20 12',
  worker:
    'M3 6H14M18 6H21M3 12H6M10 12H21M3 18H12M16 18H21M14 4V8H18V4ZM6 10V14H10V10ZM12 16V20H16V16Z',
  redis: 'M4 6L12 2L20 6L12 10ZM4 12L12 16L20 12M4 17L12 21L20 17',
}
const infrastructure = computed(() => ({
  api: {
    title: 'SoloOps API',
    note: 'Fastify',
    ok: true,
    description:
      'Dein Browser sendet das Briefing an Fastify. Nur mit persönlicher Anmeldung kannst du Aufträge starten und Protokolle öffnen.',
  },
  worker: {
    title: 'Worker',
    note: props.info.infra.worker ? 'Aktiv' : 'Kein Signal',
    ok: props.info.infra.worker,
    description:
      'Der Worker holt wartende Aufträge aus PostgreSQL und verarbeitet die gewählten Schritte nacheinander. Antworten gehen zuerst an SoloOps. Nur bei mehrstufigen Aufträgen erhält das nächste Modell die vorherigen Texte.',
  },
  db: {
    title: 'PostgreSQL',
    note:
      (props.info.infra.databaseBytes / 1048576).toLocaleString('de-DE', {
        maximumFractionDigits: 1,
      }) + ' MiB gesamt',
    ok: true,
    description:
      'Bestehende Datenbank für alle Projekte. AgentRun speichert Auftrag und Status, AgentStep die einzelnen Aufrufe. Briefings, Anfragen und Antworten sind verschlüsselt. Titel und Metadaten bleiben lesbar.',
  },
  redis: {
    title: 'Redis',
    note: props.info.infra.redis ? 'Verbunden' : 'Getrennt',
    ok: props.info.infra.redis,
    description:
      'Redis übermittelt für die Schaltzentrale nur das Lebenszeichen des Workers. Die übrigen SoloOps-Jobs nutzen hier ihre BullMQ-Warteschlangen. KI-Texte landen in PostgreSQL.',
  },
}))
const resource = computed(() =>
  selected.value in icons ? infrastructure.value[selected.value as keyof typeof icons] : null,
)
function size(bytes: number) {
  return (bytes / 1024).toLocaleString('de-DE', { maximumFractionDigits: 0 }) + ' KiB'
}
function label(id: string | null) {
  return props.info.projects.find((p) => p.id === id)?.name ?? 'Ohne Projekt'
}
const abbreviations = { claude: 'C', openai: 'O', grok: 'G', code: '</>' }
</script>
<template>
  <section class="network">
    <div class="paper-map">
      <div class="flex items-center justify-between gap-1">
        <h2 class="eyebrow">Datenfluss</h2>
        <span class="text-xs text-muted">Anfrage ↔ Antwort</span>
      </div>
      <div class="diagram">
        <svg class="lines" viewBox="0 0 1000 240" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M140 53V186H310V53H500M470 53V186M500 53H666M666 24V216M666 24H806M666 88H806M666 152H806M666 216H806"
          />
          <path
            class="active"
            :d="
              selected === 'redis'
                ? 'M470 186V53'
                : selected === 'api' || selected === 'db'
                  ? 'M140 53V186H310V53H500'
                  : selected === 'worker'
                    ? 'M140 186H310V53H500'
                    : 'M500 53H666V' +
                      (24 + 64 * info.providers.findIndex((p) => p.key === selected)) +
                      'H806'
            "
          />
          <path
            v-for="(provider, i) in info.providers"
            v-show="provider.active"
            :key="provider.key"
            class="transmitting"
            :d="'M500 53H666V' + (24 + 64 * i) + 'H806'"
          />
          <g fill="currentColor">
            <circle cx="666" cy="53" r="4" />
          </g>
        </svg>
        <div class="system-nodes">
          <button
            v-for="(n, k) in infrastructure"
            :key="k"
            type="button"
            class="node"
            :class="{ selected: selected === k }"
            :aria-pressed="selected === k"
            @click="selected = k"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
              <path :d="icons[k]" />
            </svg>
            <span
              ><b>{{ n.title }}</b
              ><small>{{ n.note }}</small></span
            ><i :class="{ on: n.ok }" />
          </button>
        </div>
        <div class="endpoints">
          <button
            v-for="p in info.providers"
            :key="p.key"
            type="button"
            class="node"
            :class="{ selected: selected === p.key }"
            :aria-pressed="selected === p.key"
            @click="selected = p.key"
          >
            <span class="letter" :class="p.key">{{ abbreviations[p.key] }}</span
            ><span
              ><b>{{ providerNames[p.key] }}</b
              ><small v-if="p.active">{{ p.active }} in Arbeit</small>
              <small v-else>{{
                p.configured
                  ? p.key === 'code'
                    ? 'Routine hinterlegt'
                    : p.model
                  : 'Nicht eingerichtet'
              }}</small></span
            ><i :class="{ on: p.configured }" />
          </button>
        </div>
      </div>
    </div>
    <aside class="flex flex-col gap-3 p-5">
      <p class="eyebrow-muted">{{ node ? 'Externer Anbieter' : 'Eigene Infrastruktur' }}</p>
      <template v-if="resource">
        <h3 class="display-lg">{{ resource.title }}</h3>
        <p class="text-sm leading-relaxed text-soft">{{ resource.description }}</p>
        <div class="mt-auto border-t border-line pt-3 text-xs">
          <p v-if="selected === 'db'" class="mb-2">
            AgentRun · {{ size(info.infra.runBytes) }} · AgentStep ·
            {{ size(info.infra.stepBytes) }}
          </p>
          <b>Weitere Verbindungen</b>
          <div class="mt-2 flex flex-wrap gap-3">
            <RouterLink class="hover:underline" to="/automations"
              >{{ info.infra.workflows.length }}
              {{ info.infra.workflows.length === 1 ? 'aktiver n8n-Flow' : 'aktive n8n-Flows' }}
              →</RouterLink
            >
            <RouterLink class="hover:underline" to="/ops"
              >{{ info.infra.repos.length }}
              {{ info.infra.repos.length === 1 ? 'Repo' : 'Repos' }} →</RouterLink
            >
          </div>
        </div>
      </template>
      <template v-else-if="node">
        <h3 class="display-lg">{{ providerNames[node.key] }}</h3>
        <p class="text-sm text-soft">
          {{
            node.key === 'code'
              ? 'Übergibt ein Ticket an eine projektspezifische Claude-Code-Routine. Die Sitzung läuft extern.'
              : node.model +
                ' · ' +
                (node.configured ? 'Schlüssel hinterlegt.' : 'API-Schlüssel fehlt.')
          }}
        </p>
        <code class="text-xs break-all">{{ node.endpoint }}</code>
        <div class="flex gap-6">
          <span
            ><b>{{ node.calls }}</b> {{ node.calls === 1 ? 'Aufruf' : 'Aufrufe' }}</span
          ><span v-if="node.key !== 'code'"
            ><template v-if="node.calls && node.usageReported === false"
              >Tokenverbrauch unbekannt</template
            ><template v-else
              ><b>{{ node.tokens.toLocaleString('de-DE') }}</b> Tokens</template
            ></span
          >
        </div>
        <p v-if="node.key === 'code' && !node.configured" class="text-xs text-muted">
          Unter „Einrichtung“ ein Projekt wählen und die Claude-Code-Routine hinterlegen.
        </p>
        <div class="mt-auto flex flex-wrap gap-2">
          <button class="btn-primary" @click="$emit('compose', node.key)">Auftrag anlegen</button
          ><button class="btn-ghost" @click="$emit('settings')">Einrichtung</button>
        </div>
      </template>
    </aside>
    <details
      v-if="info.infra.repos.length || info.infra.workflows.length"
      class="col-span-full border-t border-line text-sm"
    >
      <summary class="cursor-pointer px-5 py-3">
        Verbundene Repositories und n8n-Workflows anzeigen
      </summary>
      <div class="grid gap-3 px-5 pb-4 md:grid-cols-2">
        <div v-for="repo in info.infra.repos" :key="repo.provider + repo.slug" class="break-all">
          <b>{{ repo.slug }}</b> · {{ repo.branch }}<br /><small
            >{{ repo.provider }} · {{ label(repo.projectId) }}</small
          >
        </div>
        <div v-for="flow in info.infra.workflows" :key="flow.id" class="break-all">
          <b>{{ flow.name }}</b>
          <span v-if="flow.failStreak" class="text-bad">
            · {{ flow.failStreak }} Fehler in Folge</span
          ><br /><small>n8n · {{ label(flow.projectId) }}</small>
        </div>
      </div>
    </details>
  </section>
</template>
<style scoped>
.network {
  display: grid;
  grid-template-columns: minmax(0, 2.4fr) minmax(265px, 1fr);
  background: var(--color-raised);
  border: 1px solid var(--color-line-strong);
}
.paper-map {
  background: radial-gradient(#17171420 0.8px, transparent 1px) 2px 2px/15px 15px;
  padding: 17px 20px;
  border-right: 1px solid var(--color-line);
}
.diagram {
  display: flex;
  position: relative;
  align-items: stretch;
  justify-content: space-between;
  margin-top: 12px;
  height: 228px;
}
.lines {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: #9b9b93;
  stroke-width: 1.2;
  color: #88877f;
}
.lines path {
  vector-effect: non-scaling-stroke;
}
.lines .transmitting {
  stroke: #208550;
  stroke-width: 3;
  stroke-dasharray: 6 4;
}
@media (prefers-reduced-motion: no-preference) {
  .lines .transmitting {
    animation: send 1s linear infinite;
  }
}
@keyframes send {
  to {
    stroke-dashoffset: -30;
  }
}
.lines .active {
  stroke: #4862e2;
  stroke-width: 2;
}
.system-nodes,
.endpoints {
  z-index: 1;
  display: grid;
  align-content: space-between;
}
.system-nodes {
  width: 62%;
  grid-template-columns: 45% 45%;
  justify-content: space-between;
  padding: 27px 0;
}
.endpoints {
  width: 29%;
}
.node {
  display: flex;
  align-items: center;
  text-align: left;
  background: var(--color-raised);
  border: 1px solid var(--color-line-strong);
  min-width: 0;
  gap: 10px;
  padding: 7px 10px;
  height: 49px;
  cursor: pointer;
}
.system-nodes .node {
  height: 56px;
}
.node:hover {
  border-color: var(--color-ink);
}
.node.selected {
  color: var(--color-paper);
  background: var(--color-ink);
  border-color: var(--color-ink);
}
.node span {
  min-width: 0;
}
.node svg,
.letter {
  width: 20px;
  flex-shrink: 0;
}
.letter {
  font: 700 15px var(--font-display);
  text-align: center;
}
.letter.claude {
  color: #c4582a;
}
.letter.openai {
  color: #158066;
}
.letter.code {
  font-size: 12px;
  color: #516cdd;
}
.node.selected .letter,
.node.selected svg {
  color: var(--color-acid);
}
.node b,
.node small {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.node b {
  font: 600 14px var(--font-display);
}
.node small {
  font-size: 11px;
  opacity: 0.78;
}
.node i {
  margin-left: auto;
  width: 6px;
  height: 6px;
  background: #a5a49d;
  flex-shrink: 0;
  border-radius: 100%;
}
.node i.on {
  background: #298c59;
}
.node.selected i.on {
  background: var(--color-acid);
}
@media (max-width: 1210px) {
  .network {
    grid-template-columns: minmax(0, 1fr);
  }
  .paper-map {
    border-right: none;
    border-bottom: 1px solid var(--color-line);
  }
}
@media (max-width: 830px) {
  .node {
    gap: 4px;
    padding: 6px;
  }
  .node svg,
  .letter {
    display: none;
  }
  .paper-map {
    padding: 10px;
  }
}
@media (max-width: 540px) {
  .diagram {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    height: auto;
    gap: 16px;
  }
  .system-nodes,
  .endpoints {
    width: 100%;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    padding: 0;
  }
  .lines {
    display: none;
  }
  .node {
    padding: 6px 9px;
  }
  .endpoints {
    border-top: 1px dashed var(--color-line-strong);
    padding-top: 12px;
  }
}
</style>
