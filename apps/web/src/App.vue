<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { useAuth } from '@/stores/auth'
import { useTimer } from '@/stores/timer'
import { useOnboarding } from '@/stores/onboarding'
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

/** Navigation in three blocks: daily work, money, operations & records. */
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
      { to: '/leads', label: 'Leads' },
      { to: '/inbox', label: 'Eingang' },
    ],
  },
  {
    label: 'Abrechnen',
    items: [
      { to: '/time', label: 'Zeiten' },
      { to: '/invoices', label: 'Rechnungen' },
      { to: '/accounting', label: 'Buchhaltung' },
      { to: '/reserve', label: 'Rücklage' },
      { to: '/contracts', label: 'Verträge' },
      { to: '/clients', label: 'Kunden' },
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

const today = computed(() =>
  new Date().toLocaleDateString('de-DE', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
  }),
)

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
  if (!value && !auth.me) boot()
})
</script>

<template>
  <RouterView v-if="isPublic" />

  <div v-else class="flex h-screen overflow-hidden bg-paper">
    <!-- ------------------------------------------------------------------ -->
    <!-- Sidebar                                                             -->
    <!-- ------------------------------------------------------------------ -->
    <aside
      :class="{ 'max-md:hidden': route.name === 'agents' }"
      class="flex w-[196px] shrink-0 flex-col border-r border-line bg-shell"
    >
      <!--
        The mark needs 40px and a light ground: inside the inverted box the
        counters of the P and the N close up (measured, see BrandMark).
      -->
      <RouterLink
        to="/"
        class="flex items-center gap-3 border-b border-line px-4 py-3.5 transition-colors hover:bg-ink/[0.04]"
      >
        <BrandMark :size="40" class="shrink-0 text-ink" />
        <span class="min-w-0">
          <span class="flex items-baseline gap-1.5">
            <span class="font-display text-lg font-bold leading-none tracking-tight">soloops</span>
            <span class="h-1.5 w-1.5 rounded-full bg-acid" />
          </span>
          <span class="mt-1 block truncate text-[10px] uppercase tracking-[0.1em] text-muted">
            {{ auth.config?.companyName }}
          </span>
        </span>
      </RouterLink>

      <nav data-tour="nav" class="flex-1 overflow-y-auto py-3">
        <div v-for="group in navGroups" :key="group.label" class="mb-4">
          <div class="eyebrow-muted px-4 pb-1">{{ group.label }}</div>
          <!--
            A slot of our own instead of active-class: "/" may only be active
            exactly, while "/projects" should stay marked on "/projects/:id".
          -->
          <RouterLink
            v-for="item in group.items"
            :key="item.to"
            v-slot="{ href, navigate, isActive, isExactActive }"
            :to="item.to"
            custom
          >
            <a
              :href="href"
              :data-tour="item.to === '/settings' ? 'nav-settings' : undefined"
              class="relative flex items-center px-4 py-1.5 text-[13px] transition-colors hover:text-ink"
              :class="
                (item.to === '/' ? isExactActive : isActive)
                  ? 'nav-active font-medium text-ink'
                  : 'text-soft'
              "
              @click="navigate"
            >
              <!-- Active marker: an acid bar on the left, not a box -->
              <span
                v-if="item.to === '/' ? isExactActive : isActive"
                class="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 bg-acid"
              />
              {{ item.label }}
            </a>
          </RouterLink>
        </div>
      </nav>

      <!-- The running timer -->
      <div v-if="timer.running" data-tour="timer" class="border-t border-ink bg-acid px-4 py-3">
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

      <button
        class="border-t border-line px-4 py-2.5 text-left text-[10px] font-bold uppercase tracking-[0.12em] text-muted transition-colors hover:bg-ink hover:text-paper"
        @click="auth.logout()"
      >
        Abmelden
      </button>
    </aside>

    <!-- ------------------------------------------------------------------ -->
    <!-- Content                                                             -->
    <!-- ------------------------------------------------------------------ -->
    <div class="flex min-w-0 flex-1 flex-col">
      <header
        class="flex shrink-0 items-center gap-6 border-b border-line-strong bg-shell px-6 py-2.5"
      >
        <RouterLink v-if="route.name === 'agents'" to="/" class="text-sm font-bold md:hidden"
          >← SoloOps</RouterLink
        >
        <GlobalSearch data-tour="search" class="max-w-xl flex-1" />
        <div class="ml-auto hidden items-center gap-3 lg:flex">
          <span class="eyebrow-muted">{{ today }}</span>
          <span v-if="timer.running" class="badge badge-acid" :title="timer.running.project.name">
            ● {{ timer.display }}
          </span>
        </div>
      </header>

      <main
        class="min-w-0 flex-1 bg-paper"
        :class="
          isFullBleed
            ? 'overflow-hidden'
            : route.name === 'agents'
              ? 'overflow-y-auto px-4 py-6 md:px-7'
              : 'overflow-y-auto px-7 py-7'
        "
      >
        <RouterView v-slot="{ Component }">
          <Transition name="page" mode="out-in">
            <component :is="Component" />
          </Transition>
        </RouterView>
      </main>
    </div>

    <TourOverlay />
  </div>

  <AppDialog />
</template>
