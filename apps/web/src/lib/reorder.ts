/** Ayudas puras para ordenar arrastrando (probadas aparte de la interfaz). */

/** Mueve `activeId` a la posición de `overId`. Devuelve null si no cambia nada. */
export function moveId(ids: readonly string[], activeId: string, overId: string): string[] | null {
  const from = ids.indexOf(activeId);
  const to = ids.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return null;
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, activeId);
  return next;
}

/**
 * Aplica un orden nuevo a una lista de elementos: los que están en `ids` ocupan, en ese
 * orden, los huecos que ya ocupaban; los demás no se mueven (p. ej. las completadas).
 */
export function applyOrder<T extends { id: string }>(items: readonly T[], ids: readonly string[]): T[] {
  const wanted = new Set(ids);
  const byId = new Map(items.map((i) => [i.id, i]));
  const queue = ids.filter((id) => byId.has(id));
  let k = 0;
  return items.map((item) => (wanted.has(item.id) ? byId.get(queue[k++]!)! : item));
}
