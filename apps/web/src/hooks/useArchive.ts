import { useMutation, useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { dayContextQuery, type DayContext } from '../lib/day';
import { useInvalidateWorkspace, type SmartTask } from './useSmartLists';

export type ArchiveReason = 'archived' | 'cancelled';

export interface ArchivedProject {
  id: string;
  name: string;
  description: string | null;
  archivedAt: string;
  listCount: number;
  taskCount: number;
}

export interface ArchiveContents {
  projects: ArchivedProject[];
  tasks: (SmartTask & { archivedAt: string; archiveReason: ArchiveReason })[];
}

const ws = (workspaceId: string | undefined) => `/v1/workspaces/${workspaceId}`;

/** «Archivo» del espacio: proyectos y tareas archivados o cancelados. */
export function useArchive(workspaceId: string | undefined, ctx: DayContext) {
  return useQuery({
    queryKey: ['workspace', workspaceId, 'archive', ctx.day],
    queryFn: () => apiFetch<ArchiveContents>(`${ws(workspaceId)}/archive?${dayContextQuery(ctx)}`),
    enabled: !!workspaceId,
  });
}

/** Archivar, cancelar, restaurar y eliminar tareas. Todo refresca las vistas del espacio. */
export function useTaskLifecycle(workspaceId: string | undefined) {
  const invalidate = useInvalidateWorkspace(workspaceId);
  const opts = { onSuccess: () => void invalidate() };
  return {
    archive: useMutation({
      mutationFn: ({ taskId, reason = 'archived' }: { taskId: string; reason?: ArchiveReason }) =>
        apiFetch(`${ws(workspaceId)}/tasks/${taskId}/archive`, { method: 'POST', body: JSON.stringify({ reason }) }),
      ...opts,
    }),
    restore: useMutation({
      mutationFn: (taskId: string) => apiFetch(`${ws(workspaceId)}/tasks/${taskId}/restore`, { method: 'POST' }),
      ...opts,
    }),
    remove: useMutation({
      mutationFn: (taskId: string) => apiFetch(`${ws(workspaceId)}/tasks/${taskId}`, { method: 'DELETE' }),
      ...opts,
    }),
  };
}

/** Archivar, restaurar y eliminar proyectos completos. */
export function useProjectLifecycle(workspaceId: string | undefined) {
  const invalidate = useInvalidateWorkspace(workspaceId);
  const opts = { onSuccess: () => void invalidate() };
  return {
    archive: useMutation({
      mutationFn: (projectId: string) => apiFetch(`${ws(workspaceId)}/projects/${projectId}/archive`, { method: 'POST' }),
      ...opts,
    }),
    restore: useMutation({
      mutationFn: (projectId: string) => apiFetch(`${ws(workspaceId)}/projects/${projectId}/restore`, { method: 'POST' }),
      ...opts,
    }),
    remove: useMutation({
      mutationFn: (projectId: string) => apiFetch(`${ws(workspaceId)}/projects/${projectId}`, { method: 'DELETE' }),
      ...opts,
    }),
  };
}
