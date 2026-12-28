<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { useAuth } from '@/stores/auth'
import { useTimer } from '@/stores/timer'
import { useOnboarding } from '@/stores/onboarding'
import CaptureDialog from '@/components/CaptureDialog.vue'
import ReleaseLog from '@/components/ReleaseLog.vue'
import NavIcon from '@/components/NavIcon.vue'
import GlobalSearch from '@/components/GlobalSearch.vue'
import BrandMark from '@/components/brand/BrandMark.vue'
import TourOverlay from '@/components/TourOverlay.vue'
import AppDialog from '@/components/AppDialog.vue'

const auth = useAuth()
const timer = useTimer()
const onboarding = useOnboarding()
const route = useRoute()

const isPublic = computed(() => route.meta.public === true)
/** The calendar and friends bring their own layout and want the full width. */
const isFullBleed = computed(() => route.meta.fullBleed === true)

const navGroups = [
  {
    label: 'Arbeiten',
    items: [
      { to: '/', label: 'Dashboard' },
      { to: '/agents', label: 'Schaltzentrale' },
      { to: '/calendar', label: 'Kalender' },
      { to: '/meetings', label: 'Meetings' },
      { to: '/tasks', label: 'Aufgaben' },
      { to: '/notes', label: 'Notizen' },
      { to: '/projects', label: 'Projekte' },
    ],
  },
  {
    label: 'Vertrieb',
    items: [
      { to: '/clients', label: 'Kunden' },
      { to: '/leads', label: 'Leads' },
      { to: '/inbox', label: 'Eingang' },
    ],
  },
  {
    label: 'Finanzen',
    items: [
      { to: '/time', label: 'Zeiten' },
      { to: '/invoices', label: 'Rechnungen' },
      { to: '/accounting', label: 'Buchhaltung' },
      { to: '/reserve', label: 'Rücklage' },
      { to: '/contracts', label: 'Verträge' },
    ],
  },
  {
    label: 'Betrieb',
    items: [
      { to: '/automations', label: 'Automatisierungen' },
      { to: '/ops', label: 'Uptime & CI' },
      { to: '/settings', label: 'Einstellungen' },
    ],
  },
]

const pages = navGroups.flatMap((group) => group.items)
const compact = ref(localStorage.getItem('soloops.nav.compact') === 'true')
const drawer = ref(false)
const mobile = window.matchMedia('(max-width: 899px)')
const narrow = ref(mobile.matches)
const rail = computed(() => !narrow.value && compact.value)
const sidebar = ref<HTMLElement>()
const menuButton = ref<HTMLButtonElement>()
const main = ref<HTMLElement>()
function resize() {
  narrow.value = mobile.matches
  drawer.value = false
}
onMounted(() => mobile.addEventListener('change', resize))
onUnmounted(() => mobile.removeEventListener('change', resize))
async function toggleMenu() {
  if (!narrow.value) {
    compact.value = !compact.value
    localStorage.setItem('soloops.nav.compact', String(compact.value))
    return
  }
  drawer.value = !drawer.value
  await nextTick()
  if (drawer.value) sidebar.value?.querySelector('button')?.focus()
  else menuButton.value?.focus()
}
watch(
  () => route.path,
  () => {
    drawer.value = false
    main.value?.scrollTo(0, 0)
  },
)
function closeOnLink(event: MouseEvent) {
  if ((event.target as Element).closest('a')) drawer.value = false
}
function active(path: string) {
  return route.path === path || (path !== '/' && route.path.startsWith(path + '/'))
}
const menuTitle = computed(() =>
  narrow.value ? 'Menü öffnen' : rail.value ? 'Seitenleiste ausklappen' : 'Seitenleiste einklappen',
)
const confirmation = ref('')
let confirmationTimer: ReturnType<typeof setTimeout>
onUnmounted(() => clearTimeout(confirmationTimer))
function captured(kind: string) {
  confirmation.value = kind === 'notes' ? 'Notiz gespeichert' : 'Aufgabe erstellt'
  clearTimeout(confirmationTimer)
  confirmationTimer = setTimeout(() => {
    confirmation.value = ''
  }, 3000)
  window.dispatchEvent(new CustomEvent('soloops:created', { detail: kind }))
}
async function boot() {
  await auth.load()
  await timer.refresh()
  timer.startTicking()
  await onboarding.load()
}

onMounted(() => {
  if (!isPublic.value) boot()
})

watch(isPublic, (value) => {
  if (!value) boot()
})
</script>

<template>
  <RouterView v-if="isPublic" />

  <div v-else class="flex h-dvh overflow-hidden bg-paper" @keydown.esc="drawer && toggleMenu()">
    <div v-if="drawer" class="fixed inset-0 z-40 bg-ink/40" @click="toggleMenu" />
    <aside
      v-show="!narrow || drawer"
      id="workspace-menu"
      ref="sidebar"
      class="flex shrink-0 flex-col border-r border-line bg-shell"
      :class="[rail ? 'w-[68px]' : 'w-[222px]', { 'fixed inset-y-0 left-0 z-50': narrow }]"
    >
      <div class="flex h-16 shrink-0 items-center gap-2 px-3">
        <!-- The name has to contain what is visible (WCAG 2.5.3), so the label
             only stands in where the rail shows the mark alone. -->
        <RouterLink
          to="/"
          :aria-label="rail ? 'soloops Startseite' : undefined"
          class="flex min-w-0 flex-1 items-center gap-2.5"
          @click="drawer = false"
        >
          <BrandMark :size="40" class="shrink-0 text-ink" />
          <span v-if="!rail" class="min-w-0">
            <span
              class="flex items-center gap-1 font-display text-xl font-bold leading-tight tracking-tight"
              >soloops<span class="size-1.5 rounded-full bg-acid ring-1 ring-ink/10"
            /></span>
            <span class="block truncate text-xs text-muted">{{ auth.config?.companyName }}</span>
            <span class="sr-only">Startseite</span>
          </span>
        </RouterLink>
        <button v-if="narrow" class="p-2 text-xl" aria-label="Menü schließen" @click="toggleMenu">
          ×
        </button>
      </div>
      <nav
        data-tour="nav"
        aria-label="Hauptnavigation"
        class="min-h-0 flex-1 overflow-y-auto px-2.5 py-2"
        @click="closeOnLink"
      >
        <div v-for="group in navGroups" :key="group.label" class="mb-3 last:mb-0">
          <div v-if="!rail" class="mb-1 px-3 text-[11px] font-semibold tracking-wide text-muted">
            {{ group.label }}
          </div>
          <div v-else class="mx-2 mb-2 border-t border-line" />
          <RouterLink
            v-for="item in group.items"
            :key="item.to"
            v-slot="{ href, navigate }"
            :to="item.to"
            custom
          >
            <a
              :href="href"
              :aria-label="rail ? item.label : undefined"
              :title="rail ? item.label : undefined"
              :aria-current="active(item.to) ? 'page' : undefined"
              :data-tour="item.to === '/settings' ? 'nav-settings' : undefined"
              class="nav-link"
              :class="{ 'nav-active': active(item.to), 'justify-center': rail }"
              @click="navigate"
            >
              <NavIcon :name="item.to" /><span v-if="!rail">{{ item.label }}</span>
            </a>
          </RouterLink>
        </div>
      </nav>
      <!-- The running timer -->
      <div
        v-if="timer.running && !rail"
        data-tour="timer"
        class="border-t border-ink bg-acid px-4 py-3"
      >
        <RouterLink to="/time" class="block">
          <div class="eyebrow-muted !text-ink/60">läuft</div>
          <div class="mt-0.5 truncate font-display text-sm font-semibold hover:underline">
            {{ timer.running.project.key }}
          </div>
        </RouterLink>
        <div class="mt-1 flex items-center justify-between gap-2">
          <span class="font-display text-2xl font-semibold tabular-nums leading-none">
            {{ timer.display }}
          </span>
          <button
            class="rounded-full border border-ink px-3 py-1 text-[10px] font-bold uppercase tracking-[0.08em] transition-colors hover:bg-ink hover:text-acid"
            @click="timer.stop()"
          >
            Stopp
          </button>
        </div>
      </div>

      <RouterLink
        v-if="rail && timer.running"
        to="/time"
        class="mx-auto mb-2 rounded-lg bg-acid p-2"
        :title="timer.display"
        aria-label="Laufender Timer"
        ><NavIcon name="/time"
      /></RouterLink>
      <button
        class="flex items-center gap-3 border-t border-line px-6 py-3 text-sm text-soft hover:text-ink"
        title="Abmelden"
        aria-label="Abmelden"
        @click="auth.logout()"
      >
        <NavIcon name="logout" /><span v-if="!rail">Abmelden</span>
      </button>
    </aside>
    <div :inert="drawer" class="flex min-w-0 flex-1 flex-col">
      <header
        class="flex h-16 shrink-0 items-center gap-2 border-b border-line bg-raised px-3 sm:gap-4 sm:px-6"
      >
        <button
          ref="menuButton"
          class="rounded-lg p-2 text-soft hover:bg-paper-2"
          :aria-label="menuTitle"
          :title="menuTitle"
          aria-controls="workspace-menu"
          :aria-expanded="narrow ? drawer : !rail"
          @click="toggleMenu"
        >
          <NavIcon :name="narrow ? 'menu' : 'panel'" />
        </button>
        <GlobalSearch data-tour="search" class="min-w-0 max-w-xl flex-1" :pages="pages" />
        <div class="ml-auto flex items-center gap-3">
          <RouterLink
            v-if="timer.running"
            to="/time"
            class="badge badge-acid hidden sm:inline-flex"
            :title="timer.running.project.name"
            >● {{ timer.display }}</RouterLink
          >
          <CaptureDialog @created="captured" />
        </div>
      </header>

      <main
        ref="main"
        class="min-w-0 flex-1 bg-paper"
        :class="
          isFullBleed ? 'overflow-hidden' : 'overflow-y-auto px-4 py-5 sm:px-7 sm:py-7 xl:px-9'
        "
      >
        <RouterView v-slot="{ Component }">
          <Transition name="page" mode="out-in">
            <component :is="Component" />
          </Transition>
        </RouterView>
      </main>
    </div>

    <div
      role="status"
      class="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center"
    >
      <span v-if="confirmation" class="rounded-xl bg-ink px-5 py-3 text-sm text-paper shadow-lg"
        ><span class="mr-2 text-acid">✓</span>{{ confirmation }}</span
      >
    </div>
    <ReleaseLog />
    <TourOverlay />
  </div>

  <AppDialog />
</template>
