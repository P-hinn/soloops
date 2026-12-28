<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { highlights } from '@/lib/release'
import { useRouter } from 'vue-router'
import { useOnboarding } from '@/stores/onboarding'

/**
 * A guided tour with a spotlight.
 *
 * The cut-out comes from an enormous box-shadow rather than an SVG mask —
 * that keeps the highlighted element clickable while the rest of the page
 * stays visible but dimmed underneath.
 *
 * Steps hang off `data-tour="…"` attributes. When a target is missing
 * (because the current state does not have it, the running timer say), the
 * step is skipped instead of pointing at nothing. A step that opens another
 * page waits up to three seconds for its target, because that page may load
 * its content first.
 */

type TourStep = {
  target: string | null
  route?: string
  title: string
  body: string
}

const intro: TourStep[] = [
  {
    target: null,
    route: '/',
    title: 'Willkommen bei soloops',
    body: 'Ein kurzer Rundgang. Danach weißt du, wo der Tag anfängt und wo das Geld herauskommt. Weiter mit → oder Klick, abbrechen mit Esc.',
  },
  {
    target: '[data-tour="quickbar"]',
    route: '/',
    title: 'Ein Feld für alles',
    body: 'Schreib hin, was passieren soll — „Termin für neues Projekt mit Beispiel GmbH nächste Woche". Daraus wird ein Plan mit Kunde, Projekt, Termin und Videoraum. Angelegt wird erst, wenn du ihn geprüft und bestätigt hast.',
  },
  {
    target: '[data-tour="quick-actions"]',
    route: '/',
    title: 'Schnellaktionen',
    body: 'Öffne direkt das Formular für einen Termin, ein Meeting, eine Notiz oder eine Rechnung. Einen laufenden Timer kannst du hier auch stoppen.',
  },
  {
    target: '[data-tour="nav"]',
    route: '/',
    title: 'Deine Arbeitsbereiche',
    body: 'Arbeiten, Vertrieb, Finanzen und Betrieb haben eigene Bereiche. Über den Knopf links neben der Suche kannst du die Seitenleiste ein- und ausklappen.',
  },
  {
    target: '[data-tour="search"]',
    route: '/',
    title: 'Suche über alles',
    body: 'Mit ⌘K oder Strg+K findest du Seiten und Inhalte. Navigiere mit den Pfeiltasten und öffne einen Treffer mit Enter.',
  },
  {
    target: '[data-tour="checklist"]',
    route: '/',
    title: 'Einrichtung',
    body: 'Die Liste liest den echten Zustand: sie hakt nur ab, was tatsächlich existiert. Der hervorgehobene Punkt ist der nächste sinnvolle Schritt. Ausblenden geht jederzeit, in den Einstellungen holst du sie zurück.',
  },
  {
    target: '[data-tour="nav-settings"]',
    route: '/',
    title: 'Hier hängt der Rest',
    body: 'Google- und Apple-Kalender verbinden, Zielkalender festlegen, Dienste prüfen. Was über die .env läuft, steht dort mit Variablennamen dabei.',
  },
]

const onboarding = useOnboarding()
const router = useRouter()
const STEPS = computed<TourStep[]>(() => (onboarding.updateTour ? highlights : intro))
let origin = ''

const index = ref(0)
const rect = ref<DOMRect | null>(null)
const step = computed(() => STEPS.value[index.value] ?? null)
const isLast = computed(() => index.value >= STEPS.value.length - 1)

/** Find the target element, scroll it into view, remember its position. */
async function locate(): Promise<void> {
  const current = step.value
  if (!current) return

  const moved = !!current.route && router.currentRoute.value.path !== current.route
  if (moved) await router.push(current.route!)
  await nextTick()
  // Wait for layout and the page transition
  await new Promise((r) => setTimeout(r, 300))

  if (!onboarding.tourOpen || current !== step.value) return
  if (!current.target) {
    rect.value = null
    return
  }
  let el = document.querySelector(current.target)
  // A page that was only just opened may still be fetching what the step
  // points at. Give it a moment before deciding the target does not exist.
  for (let waited = 0; !el && moved && waited < 3000; waited += 100) {
    await new Promise((r) => setTimeout(r, 100))
    if (!onboarding.tourOpen || current !== step.value) return
    el = document.querySelector(current.target)
  }
  if (!el) {
    // The target does not exist in the current state — skip the step.
    if (!isLast.value) {
      index.value++
      await locate()
    } else {
      rect.value = null
    }
    return
  }
  // Hard scrolling rather than smooth: with 'smooth' the measurement would
  // race the animation and the spotlight lands next to the target.
  el.scrollIntoView({ behavior: 'auto', block: 'center' })
  await nextTick()

  const box = el.getBoundingClientRect()
  // A useless measurement (hidden element, collapsed layout): better to dim
  // evenly and centre the card than aim a spotlight at nothing.
  const usable =
    box.width > 0 &&
    box.height > 0 &&
    box.bottom > 0 &&
    box.top < window.innerHeight &&
    window.innerHeight > 0
  rect.value = usable ? box : null
}

async function next() {
  if (isLast.value) return finish()
  index.value++
  await locate()
}

async function prev() {
  if (index.value === 0) return
  index.value--
  await locate()
}

function finish() {
  if (onboarding.updateTour && origin) void router.push(origin)
  onboarding.closeTour()
  index.value = 0
}

function onKey(event: KeyboardEvent) {
  if (!onboarding.tourOpen) return
  if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) return
  if (event.key === 'Escape') finish()
  if (event.key === 'ArrowRight' || event.key === 'Enter') next()
  if (event.key === 'ArrowLeft') prev()
}

function onResize() {
  if (onboarding.tourOpen) locate()
}

watch(
  () => onboarding.tourOpen,
  async (open) => {
    if (open) {
      origin = ''
      index.value = 0
      window.addEventListener('keydown', onKey)
      window.addEventListener('resize', onResize)
      // The release note can be answered before the first navigation has
      // settled. Until then the route still reads as "/", and the tour would
      // return there instead of to the page it was started from.
      await router.isReady()
      if (!onboarding.tourOpen) return
      origin = router.currentRoute.value.fullPath
      locate()
    } else {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onResize)
    }
  },
)

onUnmounted(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('resize', onResize)
})

const PAD = 8

const spotlight = computed(() => {
  if (!rect.value) return null
  return {
    top: `${rect.value.top - PAD}px`,
    left: `${rect.value.left - PAD}px`,
    width: `${rect.value.width + PAD * 2}px`,
    height: `${rect.value.height + PAD * 2}px`,
  }
})

const CARD_W = 380
/** An estimated height for placement; it gets clamped afterwards anyway. */
const CARD_H = 250

/**
 * The card below the target, otherwise above it — and clamped into the
 * viewport either way. Without the clamp it slides off screen for targets
 * near the bottom edge, and the text becomes unreadable.
 */
const card = computed(() => {
  if (!rect.value) {
    return { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }
  }
  const gap = PAD + 12
  const maxTop = Math.max(16, window.innerHeight - CARD_H - 16)

  const below = rect.value.bottom + gap
  const above = rect.value.top - gap - CARD_H
  const top = below + CARD_H + 16 <= window.innerHeight ? below : above >= 16 ? above : maxTop

  const left = Math.min(
    Math.max(16, rect.value.left),
    Math.max(16, window.innerWidth - CARD_W - 16),
  )
  return { top: `${Math.min(Math.max(16, top), maxTop)}px`, left: `${left}px` }
})
</script>

<template>
  <Teleport to="body">
    <div v-if="onboarding.tourOpen && step" class="fixed inset-0 z-[100]">
      <!-- The spotlight: a hole in the dimmed remainder -->
      <div
        v-if="spotlight"
        class="pointer-events-none absolute border-2 border-acid transition-all duration-200"
        :style="{ ...spotlight, boxShadow: '0 0 0 9999px rgba(23,23,20,0.55)' }"
      />
      <!-- Without a target: dim evenly -->
      <div v-else class="absolute inset-0 bg-ink/55" />

      <!-- A click catcher, so the page stays put during the tour -->
      <div class="absolute inset-0" @click="next" />

      <div
        class="popover absolute flex max-h-[calc(100vh-2rem)] w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden"
        :style="card"
      >
        <div class="flex items-center gap-2 border-b border-ink bg-acid px-4 py-2">
          <span class="eyebrow-muted !text-ink">Rundgang</span>
          <span class="font-display text-xs font-semibold tabular-nums">
            {{ index + 1 }} / {{ STEPS.length }}
          </span>
          <button class="ml-auto text-xs text-ink/60 hover:text-ink" @click="finish">
            überspringen
          </button>
        </div>

        <div class="min-h-0 overflow-y-auto p-4">
          <h3 class="font-display text-lg font-semibold leading-snug tracking-[-0.01em]">
            {{ step.title }}
          </h3>
          <p class="mt-2 text-sm leading-relaxed text-soft">{{ step.body }}</p>

          <div class="mt-4 flex items-center gap-2">
            <button v-if="index > 0" class="btn-ghost" @click="prev">Zurück</button>
            <div class="flex flex-1 gap-1">
              <span
                v-for="(_, i) in STEPS"
                :key="i"
                class="h-1 flex-1"
                :class="i <= index ? 'bg-ink' : 'bg-line'"
              />
            </div>
            <button class="btn-primary" @click="next">
              <span>{{ isLast ? 'Fertig' : 'Weiter' }}</span>
              <span v-if="!isLast" aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
