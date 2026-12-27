<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { bookingPeriod } from '@/lib/calendar'
import { api } from '@/api'
import { formatMoney } from '@soloops/shared'
import InvoicePlans from '@/components/InvoicePlans.vue'
import PageHeader from '@/components/PageHeader.vue'
import StatCard from '@/components/StatCard.vue'

const route = useRoute()

type Invoice = {
  id: string
  number: string
  status: string
  issueDate: string
  dueDate: string
  totalCents: number
  lexofficeId: string | null
  client: { id: string; name: string; company: string | null }
  project?: { key: string } | null
}
type Client = { id: string; name: string }

const router = useRouter()
const invoices = ref<Invoice[]>([])
const clients = ref<Client[]>([])
const openCents = ref(0)
const paidCents = ref(0)
const error = ref('')
const showDraft = ref(!!route.query.new)

const creating = ref(false)
const draft = ref({
  clientId: '',
  ...bookingPeriod('previous'),
  groupByProject: true,
})

const statusTone: Record<string, string> = {
  DRAFT: '',
  SENT: 'badge-blue',
  PAID: 'badge-good',
  OVERDUE: 'badge-bad',
  CANCELLED: '',
}

const statusLabel: Record<string, string> = {
  DRAFT: 'Entwurf',
  SENT: 'gestellt',
  PAID: 'bezahlt',
  OVERDUE: 'überfällig',
  CANCELLED: 'storniert',
}

const query = ref('')
const status = ref('')
const filtered = computed(() => {
  const term = query.value.trim().toLowerCase()
  return invoices.value.filter(
    (i) =>
      (!status.value || i.status === status.value) &&
      [i.number, i.client.company, i.client.name, i.project?.key].some((v) =>
        v?.toLowerCase().includes(term),
      ),
  )
})
function clearFilters() {
  query.value = ''
  status.value = ''
}

async function load() {
  const res = await api.get<{ invoices: Invoice[]; openCents: number; paidCents: number }>(
    '/api/invoices',
  )
  invoices.value = res.invoices
  openCents.value = res.openCents
  paidCents.value = res.paidCents
}

async function createFromTime() {
  if (creating.value) return
  creating.value = true
  error.value = ''
  try {
    const created = await api.post<{ id: string }>('/api/invoices/from-time', {
      clientId: draft.value.clientId,
      from: draft.value.from,
      to: draft.value.to,
      groupByProject: draft.value.groupByProject,
    })
    await router.push(`/invoices/${created.id}`)
  } catch (err) {
    error.value = (err as Error).message
  } finally {
    creating.value = false
  }
}

onMounted(async () => {
  clients.value = await api.get<Client[]>('/api/clients')
  await load()
})
</script>

<template>
  <div>
    <PageHeader title="Rechnungen">
      <template #actions>
        <button class="btn-primary" @click="showDraft = !showDraft">Aus Zeiten erstellen</button>
      </template>
    </PageHeader>

    <InvoicePlans :clients="clients" />
    <form
      v-if="showDraft"
      class="card mb-4 grid gap-3 md:grid-cols-4"
      @submit.prevent="createFromTime"
    >
      <div>
        <label class="label">Kunde</label>
        <select v-model="draft.clientId" class="input" required>
          <option value="" disabled>wählen …</option>
          <option v-for="c in clients" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
      </div>
      <div>
        <label class="label">Leistung von</label>
        <input v-model="draft.from" type="date" class="input" required />
      </div>
      <div>
        <label class="label">bis</label>
        <input v-model="draft.to" :min="draft.from" type="date" class="input" required />
      </div>
      <div class="flex items-end gap-3">
        <label class="flex items-center gap-2 text-sm">
          <input v-model="draft.groupByProject" type="checkbox" class="accent-ink" />
          pro Projekt
        </label>
        <button class="btn-primary" :disabled="creating">
          {{ creating ? 'Erstelle …' : 'Entwurf' }}
        </button>
      </div>
      <p v-if="error" class="md:col-span-4 text-sm text-bad">{{ error }}</p>
    </form>

    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Offen" :value="formatMoney(openCents)" tone="warn" />
      <StatCard label="Bezahlt" :value="formatMoney(paidCents)" tone="good" />
      <StatCard label="Rechnungen" :value="String(invoices.length)" />
      <StatCard
        label="Entwürfe"
        :value="String(invoices.filter((i) => i.status === 'DRAFT').length)"
      />
    </div>

    <div class="mt-6 mb-3 flex flex-wrap items-center gap-2">
      <input
        v-model="query"
        type="search"
        aria-label="Rechnungen suchen"
        class="input !w-auto min-w-0 flex-1"
        placeholder="Nummer, Kunde oder Projekt"
      />
      <select v-model="status" aria-label="Rechnungsstatus" class="input !w-auto">
        <option value="">Alle Status</option>
        <option v-for="(label, key) in statusLabel" :key="key" :value="key">{{ label }}</option>
      </select>
      <span class="text-xs text-muted" role="status"
        >{{ filtered.length }} von {{ invoices.length }}</span
      >
      <button v-if="query || status" class="btn-ghost" @click="clearFilters">Zurücksetzen</button>
    </div>
    <div class="overflow-x-auto rounded-xl border border-line">
      <table class="table">
        <thead>
          <tr>
            <th>Nummer</th>
            <th>Kunde</th>
            <th>Datum</th>
            <th>Fällig</th>
            <th>Status</th>
            <th>lexoffice</th>
            <th class="text-right">Betrag</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="i in filtered" :key="i.id" class="hover:bg-ink/[0.035]">
            <td>
              <RouterLink :to="`/invoices/${i.id}`" class="font-mono text-xs hover:text-blue">
                {{ i.number }}
              </RouterLink>
            </td>
            <td>{{ i.client.company ?? i.client.name }}</td>
            <td class="text-xs text-muted">
              {{ new Date(i.issueDate).toLocaleDateString('de-DE') }}
            </td>
            <td class="text-xs text-muted">
              {{ new Date(i.dueDate).toLocaleDateString('de-DE') }}
            </td>
            <td>
              <span class="badge" :class="statusTone[i.status]">{{
                statusLabel[i.status] ?? i.status
              }}</span>
            </td>
            <td>
              <span v-if="i.lexofficeId" class="text-xs text-good">✓</span>
              <span v-else class="text-xs text-muted">—</span>
            </td>
            <td class="text-right tabular-nums">{{ formatMoney(i.totalCents) }}</td>
          </tr>
          <tr v-if="!filtered.length">
            <td colspan="7" class="py-8 text-center text-muted">
              {{
                invoices.length ? 'Keine Rechnungen für diese Auswahl.' : 'Noch keine Rechnungen.'
              }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
