<script setup lang="ts">
defineProps<{
  label: string
  value: string
  hint?: string
  tone?: 'default' | 'warn' | 'good' | 'bad'
}>()
</script>

<template>
  <div role="group" :aria-label="label" class="min-w-0 rounded-xl border border-line bg-raised p-4">
    <div class="flex items-center gap-2 text-[13px] text-soft">
      <span
        v-if="tone && tone !== 'default'"
        class="size-2 rounded-full"
        :class="{
          'bg-warn': tone === 'warn',
          'bg-good': tone === 'good',
          'bg-bad': tone === 'bad',
        }"
      />
      {{ label }}
    </div>
    <div
      class="mt-2 break-words font-display text-xl xl:text-2xl font-semibold leading-none tracking-[-0.02em] tabular-nums"
      :class="{
        'text-warn': tone === 'warn',
        'text-good': tone === 'good',
        'text-bad': tone === 'bad',
      }"
    >
      {{ value }}
    </div>
    <div v-if="hint" class="mt-1.5 text-xs text-muted">{{ hint }}</div>
  </div>
</template>
