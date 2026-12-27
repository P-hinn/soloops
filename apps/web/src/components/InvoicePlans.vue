<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { formatMoney } from '@soloops/shared'
import { api } from '@/api'
import { ask } from '@/dialog'
import { dayKeyLocal } from '@/lib/calendar'
import { euroToCents } from '@/lib/money'

type Client = { id: string; name: string; currency?: string }
type Plan = {
  id: string
  client: Client
  description: string
  amountCents: number
  months: number
  active: boolean
  nextOn: string
}
defineProps<{ clients: Client[] }>()
const intervals: Record<number, string> = { 1: 'Monatlich', 3: 'Vierteljährlich', 12: 'Jährlich' }
const plans = ref<Plan[]>([])
const expanded = ref(false)
const busy = ref(false)
const error = ref('')
const empty = () => ({
  clientId: '',
  description: '',
  amount: '',
  months: 1,
  nextOn: dayKeyLocal(new Date()),
})
const draft = ref(empty())
async function refresh(change?: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await change?.()
    plans.value = await api.get<Plan[]>('/api/invoices/plans')
  } catch (err) {
    error.value = (err as Error).message
  } finally {
    busy.value = false
  }
}
function save() {
  const { amount, ...fields } = draft.value
  const amountCents = euroToCents(amount)
  if (!amountCents || amountCents < 1 || !/^\d+([.,]\d{1,2})?$/.test(amount.trim())) {
    error.value = 'Bitte einen positiven Betrag mit höchstens zwei Nachkommastellen eingeben.'
    return
  }
  void refresh(async () => {
    await api.post('/api/invoices/plans', { ...fields, amountCents })
    draft.value = empty()
  })
}
async function toggle(plan: Plan) {
  if (
    !plan.active &&
    plan.nextOn < dayKeyLocal(new Date()) &&
    !(await ask('Beim Fortsetzen werden verpasste Termine als Entwürfe nachgeholt.', {
      danger: false,
      confirmLabel: 'Fortsetzen',
    }))
  )
    return
  await refresh(() => api.patch('/api/invoices/plans/' + plan.id, { active: !plan.active }))
}
async function remove(plan: Plan) {
  if (await ask('Serie löschen? Vorhandene Rechnungen bleiben erhalten.'))
    await refresh(() => api.del('/api/invoices/plans/' + plan.id))
}
onMounted(() => refresh())
</script>
<template>
  <section class="card mb-5">
    <button
      class="flex w-full items-center justify-between text-left"
      data-tour="plans"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <span class="font-display font-semibold"
        >Wiederkehrende Rechnungen <span class="badge">{{ plans.length }}</span></span
      >
      <span class="text-sm">{{ expanded ? 'Schließen −' : 'Serien verwalten +' }}</span>
    </button>
    <p v-if="error" role="alert" class="mt-2 text-sm text-bad">{{ error }}</p>
    <div v-if="expanded" class="mt-4">
      <p class="mb-4 text-sm text-muted">
        Alle 15 Minuten prüft der Worker fällige Serien. Pro Termin entsteht ein Entwurf ohne
        automatischen Versand. Verpasste Termine werden nachgeholt.
      </p>
      <div
        v-for="plan in plans"
        :key="plan.id"
        class="flex flex-wrap items-center gap-3 border-t border-line py-3 text-sm"
      >
        <div class="mr-auto">
          <strong>{{ plan.client.name }} · {{ plan.description }}</strong>
          <p class="text-muted">
            {{ intervals[plan.months] }} ·
            {{ plan.active ? 'Nächster Termin' : 'Pausiert · Nächster Termin' }}
            {{ plan.nextOn.split('-').reverse().join('.') }}
          </p>
        </div>
        <span>{{ formatMoney(plan.amountCents, plan.client.currency) }} netto</span>
        <button class="btn-ghost" :disabled="busy" @click="toggle(plan)">
          {{ plan.active ? 'Pausieren' : 'Fortsetzen' }}
        </button>
        <button class="text-bad" :disabled="busy" @click="remove(plan)">Löschen</button>
      </div>
      <form class="grid gap-3 border-t border-line pt-4 md:grid-cols-3" @submit.prevent="save">
        <label class="text-sm"
          >Kunde<select v-model="draft.clientId" class="input" required>
            <option disabled value="">Auswählen</option>
            <option v-for="c in clients" :key="c.id" :value="c.id">
              {{ c.name }} · {{ c.currency ?? 'EUR' }}
            </option>
          </select></label
        >
        <label class="text-sm"
          >Leistung<input
            v-model.trim="draft.description"
            class="input"
            required
            maxlength="500"
            placeholder="z. B. Wartung"
        /></label>
        <label class="text-sm"
          >Nettobetrag<input
            v-model="draft.amount"
            class="input"
            inputmode="decimal"
            required
            placeholder="0,00"
        /></label>
        <label class="text-sm"
          >Rhythmus<select v-model="draft.months" class="input">
            <option v-for="(label, n) in intervals" :key="n" :value="Number(n)">{{ label }}</option>
          </select></label
        >
        <label class="text-sm"
          >Erster Termin<input
            v-model="draft.nextOn"
            class="input"
            type="date"
            :min="dayKeyLocal(new Date())"
            required
        /></label>
        <button
          class="btn-primary self-end justify-self-end"
          :disabled="busy || !draft.description"
        >
          Serie anlegen
        </button>
      </form>
    </div>
  </section>
</template>
