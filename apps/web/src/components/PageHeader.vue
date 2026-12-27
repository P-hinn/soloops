<script setup lang="ts">
defineProps<{ title: string; subtitle?: string; eyebrow?: string }>()
</script>

<template>
  <div class="mb-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <div v-if="eyebrow" class="eyebrow mb-2">{{ eyebrow }}</div>
        <h1 class="display-xl">{{ title }}</h1>
        <p v-if="subtitle" class="mt-1.5 text-sm text-muted">{{ subtitle }}</p>
      </div>
      <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2">
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>
