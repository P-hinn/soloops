import { version } from '../../package.json'

export { version }
export const highlights = [
  {
    route: '/agents',
    target: '[data-tour="hub-now"]',
    title: 'Was gerade passiert',
    body: 'Die Schaltzentrale zeigt oben, was läuft, was auf dich wartet und was blockiert ist. Ein Klick auf eine Kachel zeigt die Ziele dazu.',
  },
  {
    route: '/agents',
    target: '[data-tour="hub-goal"]',
    title: 'Sag, was du erreichen willst',
    body: 'Beschreibe das Ziel. Ein Modell plant bis zu fünf Tickets und wählt für jedes das passende Modell. Der Worker arbeitet weiter, wenn du den Browser schließt.',
  },
  {
    route: '/agents',
    target: '[data-tour="hub-goals"]',
    title: 'Ziele und Tickets',
    body: 'Jede Karte sagt in einem Satz, wie es um das Ziel steht und wer dran ist. Das dringendste Ziel ist aufgeklappt und zeigt jeden Schritt.',
  },
  {
    route: '/agents',
    target: '[data-tour="hub-results"]',
    title: 'Wo Ergebnisse landen',
    body: 'Texte bleiben in soloops. Tickets liegen im Board des Projekts. Code entsteht als Branch oder Pull Request im Repository, die Liste verlinkt die Sitzung.',
  },
  {
    route: '/agents',
    target: '[data-tour="hub-local"]',
    title: 'Agenten auf diesem Mac',
    body: 'Die Mac-App zeigt, was in T3 Code und Claude Code arbeitet oder auf dich wartet und welche KI-Apps offen sind. Im Browser bleibt dieser Bereich leer.',
  },
  {
    route: '/settings',
    target: '[data-tour="ai"]',
    title: 'KI-Verbindungen',
    body: 'Hinterlege je Anbieter einen API-Schlüssel und wähle das Modell aus der Liste. Ohne Schlüssel startet soloops keinen Modellaufruf.',
  },
]
