import type { QueryClient } from '@tanstack/react-query';
import type { SoundName } from './sounds';

/** Lo mínimo de una tarea para decidir qué suena. */
export interface SoundTask {
  id: string;
  status: string;
  importance?: string;
  inMyDay?: boolean;
}

interface SoundPatch {
  status?: string;
  importance?: string;
}

/**
 * Qué sonido corresponde a un cambio de tarea. Suena una sola cosa por acción:
 * completar la última pendiente de Mi día suena `all-done` en lugar de `task-complete`.
 */
export function soundForTaskPatch(
  patch: SoundPatch,
  before: SoundTask | undefined,
  myDay: SoundTask[],
): SoundName | null {
  if (patch.status === 'completed' && before?.status !== 'completed') {
    const inMyDay = before?.inMyDay || myDay.some((t) => t.id === before?.id);
    const othersOpen = myDay.some((t) => t.id !== before?.id && t.status !== 'completed');
    return before && inMyDay && !othersOpen ? 'all-done' : 'task-complete';
  }
  if (patch.status !== undefined && patch.status !== 'completed' && before?.status === 'completed') {
    return 'task-uncomplete';
  }
  if (patch.importance === 'high' && before?.importance !== 'high') return 'task-important';
  return null;
}

/** Busca la tarea en las listas ya cargadas (sin pedir nada al servidor). */
export function findCachedTask(qc: QueryClient, workspaceId: string | undefined, taskId: string): SoundTask | undefined {
  for (const [, data] of qc.getQueriesData<unknown>({ queryKey: ['workspace', workspaceId] })) {
    const found = tasksIn(data).find((t) => t.id === taskId);
    if (found) return found;
  }
  return undefined;
}

/** Las tareas de Mi día de hoy que ya están en caché. */
export function cachedMyDay(qc: QueryClient, workspaceId: string | undefined): SoundTask[] {
  const lists = qc.getQueriesData<SoundTask[]>({ queryKey: ['workspace', workspaceId, 'smart', 'my-day'] });
  return lists.flatMap(([, data]) => (Array.isArray(data) ? data : []));
}

function tasksIn(data: unknown): SoundTask[] {
  if (Array.isArray(data)) return data.filter(isTask);
  if (data && typeof data === 'object') {
    const d = data as Record<string, unknown>;
    if (isTask(d)) return [d];
    return Object.values(d).flatMap((v) => (Array.isArray(v) ? v.filter(isTask) : []));
  }
  return [];
}

function isTask(v: unknown): v is SoundTask {
  return !!v && typeof v === 'object' && typeof (v as SoundTask).id === 'string' && typeof (v as SoundTask).status === 'string';
}

const TAP_KEY = 'dotask.sound.tap';

/** El toque al abrir paneles es opcional y empieza apagado (por dispositivo). */
export function getTapEnabled(): boolean {
  try {
    return localStorage.getItem(TAP_KEY) === 'on';
  } catch {
    return false;
  }
}

export function setTapEnabled(on: boolean) {
  try {
    localStorage.setItem(TAP_KEY, on ? 'on' : 'off');
  } catch {
    /* almacenamiento bloqueado */
  }
}

/** Sonido de cada tipo de aviso push cuando la app está abierta. */
export function soundForPushKind(kind: unknown): SoundName | null {
  if (kind === 'reminder' || kind === 'event' || kind === 'digest' || kind === 'test') return 'reminder';
  if (kind === 'overdue') return 'task-overdue';
  if (kind === 'claude') return 'claude-action';
  return null;
}
