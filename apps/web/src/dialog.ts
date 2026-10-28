import { shallowRef } from 'vue'

/**
 * Asking before something is gone.
 *
 * `window.confirm` and `window.prompt` do nothing in the desktop app: the
 * WKWebView it runs in has no handler for them, so `confirm` answers false
 * without showing anything and every delete button looked dead. This is the
 * same question as a dialog of our own, rendered by AppDialog in App.vue.
 */

export type Question = {
  message: string
  /** With an input field; the answer is its text, or null on cancel. */
  input: boolean
  confirmLabel: string
  danger: boolean
  resolve: (answer: string | null) => void
}

export const question = shallowRef<Question | null>(null)

function open(q: Omit<Question, 'resolve'>): Promise<string | null> {
  // A question still open is answered with "no" rather than left hanging.
  question.value?.resolve(null)
  return new Promise((resolve) => {
    question.value = {
      ...q,
      resolve: (answer) => {
        question.value = null
        resolve(answer)
      },
    }
  })
}

/** Yes or no. Destructive by default — that is what it is asked for. */
export async function ask(
  message: string,
  options: { confirmLabel?: string; danger?: boolean } = {},
): Promise<boolean> {
  const answer = await open({
    message,
    input: false,
    confirmLabel: options.confirmLabel ?? 'Löschen',
    danger: options.danger ?? true,
  })
  return answer !== null
}

/** A line of text, or null when cancelled. */
export function askText(message: string): Promise<string | null> {
  return open({ message, input: true, confirmLabel: 'Speichern', danger: false })
}
