<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { question } from '@/dialog'

/** The one dialog of the app — see dialog.ts for why it is not `confirm`. */

const text = ref('')
const field = ref<HTMLInputElement | null>(null)
const confirmButton = ref<HTMLButtonElement | null>(null)

watch(question, async (q) => {
  if (!q) return
  text.value = ''
  await nextTick()
  // Focus where the answer goes, so Enter and Escape work right away.
  ;(q.input ? field.value : confirmButton.value)?.focus()
})

function answer(yes: boolean) {
  const q = question.value
  if (!q) return
  q.resolve(yes ? (q.input ? text.value : '') : null)
}
</script>

<template>
  <div
    v-if="question"
    class="fixed inset-0 z-50 flex items-start justify-center bg-ink/25 p-6 pt-[20vh]"
    role="dialog"
    aria-modal="true"
    @click.self="answer(false)"
    @keydown.esc="answer(false)"
  >
    <form class="w-full max-w-md border-2 border-ink bg-paper" @submit.prevent="answer(true)">
      <p class="whitespace-pre-line p-5 text-sm">{{ question.message }}</p>
      <div v-if="question.input" class="px-5 pb-2">
        <input ref="field" v-model="text" class="input w-full" @keydown.esc="answer(false)" />
      </div>
      <div class="flex justify-end gap-2 border-t border-line px-5 py-3">
        <button type="button" class="btn-ghost" @click="answer(false)">Abbrechen</button>
        <button
          ref="confirmButton"
          type="submit"
          :class="question.danger ? 'btn-danger' : 'btn-primary'"
        >
          {{ question.confirmLabel }}
        </button>
      </div>
    </form>
  </div>
</template>
