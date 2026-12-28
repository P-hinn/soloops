<script setup lang="ts">
import { ref, watch } from 'vue'
import { useOnboarding } from '@/stores/onboarding'
import { highlights, version } from '@/lib/release'

const onboarding = useOnboarding()
const dialog = ref<HTMLDialogElement>()
watch(
  () => onboarding.releaseOpen,
  (open) => {
    if (open) dialog.value?.showModal()
    else dialog.value?.close()
  },
  { flush: 'post', immediate: true },
)
</script>

<template>
  <dialog
    ref="dialog"
    aria-labelledby="release-title"
    class="m-auto max-h-[85vh] w-[min(94vw,36rem)] overflow-auto border border-ink bg-raised text-ink shadow-xl backdrop:bg-ink/50"
    @cancel.prevent="onboarding.closeRelease()"
  >
    <div class="flex items-center justify-between bg-ink px-6 py-4 text-paper">
      <span class="font-display font-bold"
        >soloops <span class="text-acid">/ {{ version }}</span></span
      >
      <button aria-label="Dialog schließen" class="text-xl" @click="onboarding.closeRelease()">
        ×
      </button>
    </div>
    <div class="px-6 pt-5">
      <h2 id="release-title" class="font-display text-3xl font-semibold tracking-tight">
        Was ist neu?
      </h2>
      <div
        v-for="(item, index) in highlights"
        :key="item.title"
        class="flex gap-4 border-b border-line py-3"
      >
        <span class="font-mono text-xs text-muted">0{{ index + 1 }}</span>
        <div>
          <h3 class="font-semibold">{{ item.title }}</h3>
          <p class="mt-1 text-sm text-soft">{{ item.body }}</p>
        </div>
      </div>
      <details class="border-b border-line py-3 text-sm text-soft">
        <summary class="cursor-pointer">0.3.0 · Dashboard, Suche und Serienrechnungen</summary>
        <p class="mt-2">
          Einklappbare Seitenleiste, Suche mit ⌘K, Schnellerfassung mit ⌘⇧E, wiederkehrende
          Rechnungen als Entwurf und das Backup-Fenster der Mac-App in den Einstellungen.
        </p>
      </details>
      <details class="py-3 text-sm text-soft">
        <summary class="cursor-pointer">0.2.0 · Zeiten und Rechnungen</summary>
        <p class="mt-2">
          Ganze Kalendertage, getrennte Positionen pro Stundensatz und Schutz vor Doppelabrechnung.
          Projektfristen lassen sich auch in WebKit entfernen.
        </p>
      </details>
    </div>
    <footer class="sticky bottom-0 flex justify-end gap-3 border-t border-line bg-raised px-6 py-4">
      <button class="btn-ghost" @click="onboarding.closeRelease()">Schließen</button>
      <button class="btn-primary" @click="onboarding.startUpdateTour()">Neue Tour starten →</button>
    </footer>
  </dialog>
</template>
