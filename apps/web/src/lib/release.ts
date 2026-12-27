import { version } from '../../package.json'

export { version }
export const highlights = [
  {
    route: '/',
    target: '[data-tour="focus"]',
    title: 'Dein Tag auf einen Blick',
    body: 'Öffne Aufgaben und Termine direkt im Dashboard. Die Seitenleiste lässt sich einklappen. Mit ⌘K oder Strg+K suchst du nach Seiten und Inhalten.',
  },
  {
    route: '/',
    target: '[data-tour="capture"]',
    title: 'Festhalten, ohne die Seite zu wechseln',
    body: 'Mit ⌘⇧E oder Strg+Umschalt+E erfasst du überall in soloops eine Aufgabe oder Notiz. Das funktioniert auch ohne KI.',
  },
  {
    route: '/time',
    target: '[data-tour="periods"]',
    title: 'Zeiten schneller prüfen',
    body: 'Wechsle direkt zum Vormonat. Die Summen enthalten auch ältere Einträge und berücksichtigen die gebuchten Stundensätze.',
  },
  {
    route: '/invoices',
    target: '[data-tour="plans"]',
    title: 'Wiederkehrende Rechnungen',
    body: 'Lege einen festen Betrag und einen Rhythmus fest. Der Worker erstellt einen Entwurf. Du prüfst und versendest ihn selbst.',
  },
  {
    route: '/settings',
    target: '[data-tour="backups"]',
    title: 'Backups und Wiederherstellung',
    body: 'Hier findest du das Backup-Fenster der Mac-App. Dort aktivierst du automatische Sicherungen und kannst einen früheren Stand wiederherstellen.',
  },
]
