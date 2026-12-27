<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '@/api'
import NavIcon from './NavIcon.vue'

type Hit = { type: string; id: string; title: string; snippet: string; url: string }
const props = defineProps<{ pages: { to: string; label: string }[] }>()
const router = useRouter()
const query = ref('')
const hits = ref<Hit[]>([])
const open = ref(false)
const field = ref<HTMLInputElement>()
const active = ref(0)
const pending = ref(false)
const failed = ref(false)
const shortcut = /Mac/.test(navigator.platform) ? '⌘ K' : 'Strg K'
const term = computed(() => query.value.trim())
const results = computed(() => {
  const pages = props.pages
    .filter((p) => p.label.toLowerCase().includes(term.value.toLowerCase()))
    .map((p) => ({ type: 'page', title: p.label, id: p.to, url: p.to, snippet: '' }))
  return [...pages, ...hits.value]
})
const visible = computed(() => open.value && !!term.value)
watch(term, (value, _, cleanup) => {
  active.value = 0
  hits.value = []
  failed.value = false
  pending.value = value.length >= 2
  if (!pending.value) return
  let current = true
  const handle = setTimeout(async () => {
    try {
      const res = await api.get<{ hits: Hit[] }>('/api/search', { q: value })
      if (current) hits.value = res.hits
    } catch {
      if (current) failed.value = true
    } finally {
      if (current) pending.value = false
    }
  }, 200)
  cleanup(() => {
    current = false
    clearTimeout(handle)
  })
})
function close() {
  open.value = false
  active.value = 0
}
function go(hit?: Hit) {
  if (!hit || !visible.value) return
  close()
  field.value?.blur()
  query.value = ''
  void router.push(hit.url)
}
async function move(change: number) {
  open.value = true
  const n = results.value.length
  if (!n) return
  active.value = (active.value + change + n) % n
  await nextTick()
  document.getElementById('search-hit-' + active.value)?.scrollIntoView({ block: 'nearest' })
}
function keydown(event: KeyboardEvent) {
  if (
    (event.metaKey || event.ctrlKey) &&
    event.key.toLowerCase() === 'k' &&
    !document.querySelector('dialog[open]')
  ) {
    event.preventDefault()
    field.value?.focus()
    field.value?.select()
    open.value = true
  }
}
onMounted(() => window.addEventListener('keydown', keydown))
onUnmounted(() => window.removeEventListener('keydown', keydown))
const typeLabel: Record<string, string> = {
  page: 'Seite',
  note: 'Notiz',
  meeting: 'Meeting',
  lead: 'Lead',
  mail: 'Mail',
  project: 'Projekt',
  client: 'Kunde',
  invoice: 'Rechnung',
}
</script>

<template>
  <div class="relative">
    <div
      class="flex items-center gap-2 rounded-lg border border-line bg-paper px-3 text-muted focus-within:border-blue focus-within:bg-raised"
    >
      <NavIcon name="search" />
      <input
        ref="field"
        v-model="query"
        type="search"
        role="combobox"
        aria-label="Suche"
        :aria-expanded="visible"
        aria-controls="search-results"
        :aria-activedescendant="visible && results.length ? 'search-hit-' + active : undefined"
        autocomplete="off"
        class="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink outline-none"
        placeholder="Suchen …"
        title="Seiten und Inhalte suchen"
        @focus="open = true"
        @input="open = true"
        @blur="close"
        @keydown.esc.prevent="close"
        @keydown.down.prevent="move(1)"
        @keydown.up.prevent="move(-1)"
        @keydown.enter.prevent="go(results[active])"
      />
      <kbd
        class="hidden shrink-0 rounded border border-line bg-raised px-1.5 py-0.5 text-xs sm:block"
        >{{ shortcut }}</kbd
      >
    </div>
    <div
      v-if="visible"
      id="search-results"
      role="listbox"
      aria-label="Suchergebnisse"
      class="popover absolute z-30 mt-2 max-h-[60vh] w-full overflow-y-auto p-1.5 max-sm:fixed max-sm:inset-x-3 max-sm:w-auto"
      @mousedown.prevent
    >
      <div
        v-for="(hit, i) in results"
        :id="'search-hit-' + i"
        :key="hit.type + hit.id"
        role="option"
        :aria-selected="active === i"
        class="cursor-pointer rounded-lg px-3 py-2.5 text-sm"
        :class="active === i ? 'bg-paper-2' : 'hover:bg-paper'"
        @click="go(hit)"
      >
        <div class="flex items-center gap-3">
          <NavIcon v-if="hit.type === 'page'" :name="hit.url" /><span
            class="min-w-0 flex-1 truncate font-medium"
            >{{ hit.title }}</span
          ><span class="text-xs text-muted">{{ typeLabel[hit.type] }}</span>
        </div>
        <p v-if="hit.snippet" class="mt-1 line-clamp-2 text-xs text-soft">{{ hit.snippet }}</p>
      </div>
      <p v-if="pending || failed || !results.length" role="status" class="p-3 text-sm text-muted">
        {{
          pending
            ? 'Suche …'
            : failed
              ? 'Inhalte konnten nicht geladen werden.'
              : term.length < 2
                ? 'Für Inhalte mindestens zwei Zeichen eingeben.'
                : 'Keine Treffer. Versuche einen anderen Suchbegriff.'
        }}
      </p>
    </div>
  </div>
</template>
