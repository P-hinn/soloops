import { createRouter, createWebHistory } from 'vue-router'
import { getToken } from '@/api'

const routes = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/LoginView.vue'),
    meta: { public: true },
  },
  { path: '/', name: 'dashboard', component: () => import('@/views/DashboardView.vue') },
  {
    path: '/calendar',
    name: 'calendar',
    component: () => import('@/views/CalendarView.vue'),
    meta: { fullBleed: true },
  },
  { path: '/meetings', name: 'meetings', component: () => import('@/views/MeetingsView.vue') },
  {
    path: '/meetings/:id',
    name: 'meeting',
    component: () => import('@/views/MeetingDetailView.vue'),
  },
  { path: '/agents', name: 'agents', component: () => import('@/views/AgentsView.vue') },
  { path: '/tasks', name: 'tasks', component: () => import('@/views/TasksView.vue') },
  { path: '/notes/:id?', name: 'notes', component: () => import('@/views/NotesView.vue') },
  { path: '/projects', name: 'projects', component: () => import('@/views/ProjectsView.vue') },
  {
    path: '/projects/:id',
    name: 'project',
    component: () => import('@/views/ProjectDetailView.vue'),
  },
  { path: '/contracts', name: 'contracts', component: () => import('@/views/ContractsView.vue') },
  { path: '/clients/:id?', name: 'clients', component: () => import('@/views/ClientsView.vue') },
  { path: '/leads', name: 'leads', component: () => import('@/views/LeadsView.vue') },
  { path: '/leads/:id', name: 'lead', component: () => import('@/views/LeadDetailView.vue') },
  { path: '/inbox', name: 'inbox', component: () => import('@/views/InboxView.vue') },
  { path: '/time', name: 'time', component: () => import('@/views/TimeView.vue') },
  { path: '/invoices', name: 'invoices', component: () => import('@/views/InvoicesView.vue') },
  {
    path: '/invoices/:id',
    name: 'invoice',
    component: () => import('@/views/InvoiceDetailView.vue'),
  },
  { path: '/ops', name: 'ops', component: () => import('@/views/OpsView.vue') },
  {
    path: '/automations',
    name: 'automations',
    component: () => import('@/views/AutomationsView.vue'),
  },
  {
    path: '/accounting',
    name: 'accounting',
    component: () => import('@/views/AccountingView.vue'),
  },
  { path: '/reserve', name: 'reserve', component: () => import('@/views/ReserveView.vue') },
  { path: '/settings', name: 'settings', component: () => import('@/views/SettingsView.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export const router = createRouter({ history: createWebHistory(), routes })

router.beforeEach((to) => {
  if (!to.meta.public && !getToken()) return { name: 'login' }
  if (to.name === 'login' && getToken()) return { name: 'dashboard' }
  return true
})
