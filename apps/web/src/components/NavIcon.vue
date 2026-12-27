<script setup lang="ts">
defineProps<{ name: string }>()
const paths: Record<string, string> = {
  '/': 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  '/agents':
    'M12 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M12 9v4 M6 17v-4h12v4 M8 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M20 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  '/calendar': 'M3 5h18v16H3z M3 10h18 M8 3v4 M16 3v4 M8 15h2 M14 15h2',
  '/meetings': 'M3 6h12v12H3z M15 10l6-3v10l-6-3',
  '/tasks': 'M3 6l2 2 4-5 M12 6h9 M3 13l2 2 4-5 M12 13h9 M4 20h3 M12 20h9',
  '/notes': 'M4 3h16v12l-6 6H4z M14 21v-6h6 M8 8h8 M8 12h4',
  '/projects': 'M3 5h7l2 3h9v12H3z M3 11h18',
  '/leads': 'M3 19l7-7 4 3 7-10 M14 5h7v7',
  '/inbox': 'M3 5h18v14H3z M3 6l9 7 9-7',
  '/time': 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l4 2',
  '/invoices': 'M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21z M9 8h6 M9 12h6',
  '/accounting': 'M3 20h18 M5 16v-5 M12 16V4 M19 16V8',
  '/reserve': 'M12 3l8 3v6q0 6-8 9-8-3-8-9V6z M9 12l2 2 4-4',
  '/contracts': 'M4 4h10 M4 4v16h16v-8 M9 15l1-4 9-9 3 3-9 9z',
  '/clients': 'M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M2 20q0-5 7-5t7 5 M16 5q6 3 0 6 M18 15q4 1 4 5',
  '/automations': 'M14 2L4 14h7l-1 8 10-13h-7z',
  '/ops': 'M2 12h5l3-9 4 18 3-9h5',
  '/settings':
    'M3 7h3 M10 7h11 M3 17h11 M18 17h3 M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  menu: 'M3 5h18 M3 12h18 M3 19h18',
  panel: 'M3 4h18v16H3z M9 4v16',
  logout: 'M10 4H4v16h6 M10 12h11 M17 8l4 4-4 4',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
}
</script>
<template>
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    class="size-[18px] shrink-0"
  >
    <path :d="paths[name]" />
  </svg>
</template>
