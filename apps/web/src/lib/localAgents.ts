/**
 * What the macOS app reports about other AI tools on this machine.
 *
 * Mirrors `apps/desktop/src-tauri/src/agents.rs`. The data never passes the
 * server: the app reads local registries and hands them to its own window.
 */
export type LocalStatus = 'busy' | 'waiting' | 'idle' | 'open'
export type LocalSession = {
  source: 't3' | 'claude-code' | 'app' | 'browser'
  tool: string
  title: string
  place: string | null
  status: LocalStatus
  since: number | null
}
export type LocalSource = {
  key: string
  name: string
  state: 'ok' | 'missing' | 'error' | 'off'
  note: string
}
export type LocalSnapshot = { scannedAt: number; sources: LocalSource[]; sessions: LocalSession[] }

export const localStatus: Record<LocalStatus, string> = {
  busy: 'Arbeitet',
  waiting: 'Wartet',
  idle: 'Bereit',
  open: 'Offen',
}

/**
 * What the hub may say about this Mac in one number.
 *
 * `known` is false whenever nobody looked: in a plain browser, in an app that
 * predates the scan, and before the first answer. A zero would read as
 * "nothing is working" there, which nobody checked.
 */
export type LocalSummary = { known: boolean; busy: number; waiting: number; reason: string }

/** Sessions that report their own state, as opposed to a window that is open. */
export function working(snapshot?: LocalSnapshot) {
  return snapshot?.sessions.filter((s) => s.status === 'busy').length ?? 0
}

/** Sessions that stopped to ask their person something. */
export function asking(snapshot?: LocalSnapshot) {
  return snapshot?.sessions.filter((s) => s.status === 'waiting').length ?? 0
}
