/** Días que algo pasa en la Papelera antes de purgarse. */
export const TRASH_DAYS = 30;
const DAY_MS = 86_400_000;

/** Solo el dueño (o un administrador) del espacio elimina proyectos (D2). */
export const canDeleteProjects = (role: string | null | undefined) => role === 'owner' || role === 'admin';

export const PROJECT_DELETE_FORBIDDEN = 'Solo el dueño del espacio puede eliminar proyectos. Puedes archivarlo.';

/** Días que le quedan en la Papelera (redondeado hacia arriba, nunca negativo). */
export function daysLeft(deletedAt: Date, now = new Date()): number {
  const expires = deletedAt.getTime() + TRASH_DAYS * DAY_MS;
  return Math.max(0, Math.ceil((expires - now.getTime()) / DAY_MS));
}

/** Antes de esta fecha, lo de la Papelera se purga. */
export const purgeBefore = (now = new Date()) => new Date(now.getTime() - TRASH_DAYS * DAY_MS);

/**
 * Motivo con el que vuelve una tarea que sale de la Papelera (o de una lista archivada):
 * si su proyecto o su lista siguen archivados, queda archivada con ellos.
 */
export function reasonOnReturn(list: { archivedAt: Date | null; project: { archivedAt: Date | null } }): 'project' | 'list' | null {
  if (list.project.archivedAt) return 'project';
  if (list.archivedAt) return 'list';
  return null;
}
