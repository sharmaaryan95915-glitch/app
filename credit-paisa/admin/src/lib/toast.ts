/** A tiny store for the toasts the <Toaster /> in components/ui renders. */
export interface Toast {
  id: number
  text: string
  tone: 'good' | 'critical'
}

let toasts: Toast[] = []
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

/** Shows a short confirmation (or error) at the bottom right for 4 seconds. */
export function toast(text: string, tone: Toast['tone'] = 'good') {
  const id = nextId++
  toasts = [...toasts, { id, text, tone }]
  emit()
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id)
    emit()
  }, 4000)
}

export function subscribeToasts(cb: () => void) {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

export const getToasts = () => toasts
