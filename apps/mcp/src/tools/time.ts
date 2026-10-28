import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { del, get, patch, post, tool } from '../client.js'

export function registerTime(server: McpServer): void {
  tool(
    server,
    'soloops_timer_status',
    'Zeigt den aktuell laufenden Timer (falls einer läuft).',
    {},
    async () => (await get('/api/time/running')) ?? { running: false },
  )

  tool(
    server,
    'soloops_timer_start',
    'Startet einen Timer auf ein Projekt oder direkt auf eine Aufgabe. Bei einer Aufgabe kommt das Projekt ' +
      'von der Aufgabe. Ein bereits laufender Timer wird automatisch gestoppt — läuft er schon auf dasselbe ' +
      'Ziel (gleiches Projekt/Aufgabe, keine neue Beschreibung), kommt der laufende zurück.',
    {
      projectId: z.string().optional(),
      taskId: z.string().optional().describe('Aufgabe, auf die die Zeit gebucht wird'),
      description: z.string().default(''),
      billable: z.boolean().default(true),
    },
    ({ taskId, ...args }) =>
      post('/api/time/start', { ...args, actionItemId: taskId, source: 'MCP' }),
  )

  tool(
    server,
    'soloops_timer_stop',
    'Stoppt den laufenden Timer. Unter einer Minute wird der Eintrag verworfen (discarded: true). ' +
      'Kommt needsDescription: true zurück, den Nutzer fragen, was gemacht wurde, und mit ' +
      'soloops_update_time nachtragen.',
    { description: z.string().optional().describe('Was gemacht wurde') },
    (args) => post('/api/time/stop', args),
  )

  tool(
    server,
    'soloops_log_time',
    'Trägt Zeit nachträglich ein (z.B. „gestern 2h Konzeption").',
    {
      projectId: z.string(),
      taskId: z.string().optional().describe('Aufgabe, auf die die Zeit gebucht wird'),
      description: z.string(),
      startedAt: z.string().describe('ISO-8601 Zeitstempel'),
      endedAt: z.string().describe('ISO-8601 Zeitstempel'),
      billable: z.boolean().default(true),
      tags: z.array(z.string()).optional(),
    },
    ({ taskId, ...args }) => post('/api/time', { ...args, actionItemId: taskId }),
  )

  tool(
    server,
    'soloops_update_time',
    'Zeiteintrag korrigieren: Beschreibung, Zeitraum, Projekt, abrechenbar ja/nein. Die Dauer wird neu gerechnet.',
    {
      timeEntryId: z.string(),
      description: z.string().optional(),
      startedAt: z.string().optional().describe('ISO-8601'),
      endedAt: z.string().optional().describe('ISO-8601'),
      projectId: z.string().optional(),
      taskId: z.string().nullish().describe('Aufgabe zuordnen, null löst die Zuordnung'),
      billable: z.boolean().optional(),
      tags: z.array(z.string()).optional(),
    },
    ({ timeEntryId, taskId, ...body }) =>
      patch(`/api/time/${timeEntryId}`, {
        ...body,
        ...(taskId === undefined ? {} : { actionItemId: taskId }),
      }),
  )

  tool(
    server,
    'soloops_delete_time',
    'Zeiteintrag löschen. Abgerechnete Einträge bleiben stehen — die hängen an einer Rechnung.',
    { timeEntryId: z.string() },
    ({ timeEntryId }) => del(`/api/time/${timeEntryId}`),
  )

  tool(
    server,
    'soloops_time_report',
    'Zeitauswertung für einen Zeitraum, gruppiert nach Projekt, inklusive Gegenwert in Euro. ' +
      'Tage sind Kalendertage in Europe/Berlin, „to" zählt mit.',
    {
      from: z.string().describe('YYYY-MM-DD (ganzer Tag, Europe/Berlin) oder ISO-Zeitstempel'),
      to: z.string().describe('YYYY-MM-DD, inklusiv, oder ISO-Zeitstempel'),
      billableOnly: z.boolean().default(false),
    },
    (args) => get('/api/time/report', args),
  )

  tool(
    server,
    'soloops_list_time',
    'Zeiteinträge eines Zeitraums mit Status: running, open (abrechenbar, offen), not_billable, ' +
      'draft (auf einem Rechnungsentwurf) oder billed (gestellte Rechnung) — dazu die Rechnungsnummer. ' +
      'Tage sind Kalendertage in Europe/Berlin, „to" zählt mit.',
    {
      from: z.string().describe('YYYY-MM-DD (ganzer Tag, Europe/Berlin) oder ISO-Zeitstempel'),
      to: z.string().describe('YYYY-MM-DD, inklusiv, oder ISO-Zeitstempel'),
      projectId: z.string().optional(),
      clientId: z.string().optional(),
    },
    (args) => get('/api/time', { ...args, take: 1000 }),
  )
}
