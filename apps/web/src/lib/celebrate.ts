/**
 * Celebraciones puntuales (p. ej. Mi día terminado). Como `undo.ts`: `celebrate()` desde
 * cualquier sitio y `<CelebrationHost />` la muestra.
 */
export interface CelebrationEvent {
  title: string;
  message?: string;
}

type Listener = (event: CelebrationEvent) => void;
const listeners = new Set<Listener>();

export function celebrate(event: CelebrationEvent) {
  listeners.forEach((l) => l(event));
}

export function subscribeCelebration(listener: Listener) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
