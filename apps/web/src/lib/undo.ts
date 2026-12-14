/**
 * Avisos con «Deshacer» (archivar, cancelar…). Un pequeño almacén sin dependencias:
 * `showUndo()` desde cualquier sitio y `<UndoToaster />` los pinta.
 */
export interface UndoToast {
  id: number;
  message: string;
  undo?: () => void | Promise<unknown>;
}

type Listener = (toasts: UndoToast[]) => void;

let toasts: UndoToast[] = [];
let nextId = 1;
const listeners = new Set<Listener>();
const DURATION_MS = 6000;

const emit = () => listeners.forEach((l) => l(toasts));

export function showUndo(message: string, undo?: UndoToast['undo']) {
  const toast = { id: nextId++, message, undo };
  toasts = [...toasts.slice(-2), toast];
  emit();
  window.setTimeout(() => dismissUndo(toast.id), DURATION_MS);
}

export function dismissUndo(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export function subscribeUndo(listener: Listener) {
  listeners.add(listener);
  listener(toasts);
  return () => void listeners.delete(listener);
}
