import { useMutation, useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { dayContextQuery, type DayContext } from '../lib/day';
import { useInvalidateWorkspace, type SmartTask } from './useSmartLists';
import { playSound } from '../lib/sounds';

export type ArchiveReason = 'archived' | 'cancelled';

export interface ArchivedProject {
  id: string;
  name: string;
  description: string | null;
  archivedAt: string;
  archivedBy?: { id: string; displayName: string } | null;
  listCount: number;
  taskCount: number;
}

export interface ArchivePreview {
  id: string;
  name: string;
  archived: boolean;
  listCount: number;
  taskCount: number;
  openTaskCount: number;
}

export function useArchivedProjects(workspaceId: string | undefined) {
  return useQuery({
    queryKey: ['workspace', workspaceId, 'projects', 'archived'],
    queryFn: () => apiFetch<ArchivedProject[]>(`/v1/workspaces/${workspaceId}/projects?archived=true`),
    enabled: !!workspaceId,
  });
}

export interface ArchivedList {
  id: string;
  name: string;
  archivedAt: string;
  project: { id: string; name: string };
  taskCount: number;
}

export interface ArchiveContents {
  projects: ArchivedProject[];
  lists: ArchivedList[];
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

export function useArchivePreview(workspaceId: string | undefined, projectId: string | null) {
  return useQuery({
    queryKey: ['workspace', workspaceId, 'project', projectId, 'archive-preview'],
    queryFn: () => apiFetch<ArchivePreview>(`/v1/workspaces/${workspaceId}/projects/${projectId}/archive-preview`),
    enabled: !!workspaceId && !!projectId,
    staleTime: 0,
  });
}

export function useArchiveProject(workspaceId: string | undefined) {
  const invalidate = useInvalidateWorkspace(workspaceId);
  return useMutation({
    mutationFn: ({ projectId, confirmName }: { projectId: string; confirmName: string }) =>
      apiFetch<{ archivedTasks: number }>(`/v1/workspaces/${workspaceId}/projects/${projectId}/archive`, {
        method: 'POST',
        body: JSON.stringify({ confirmName }),
      }),
    onSuccess: () => {
      void playSound('task-archive');
      void invalidate();
    },
  });
}

export function useRestoreProject(workspaceId: string | undefined) {
  const invalidate = useInvalidateWorkspace(workspaceId);
  return useMutation({
    mutationFn: (projectId: string) =>
      apiFetch<{ restoredTasks: number }>(`/v1/workspaces/${workspaceId}/projects/${projectId}/restore`, {
        method: 'POST',
      }),
    onSuccess: () => void invalidate(),
  });
}

/** Listas de un proyecto (también de uno archivado, que no sale en la navegación). */
export function useProjectLists(workspaceId: string | undefined, projectId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['workspace', workspaceId, 'project', projectId, 'lists'],
    queryFn: () =>
      apiFetch<{ id: string; name: string }[]>(`/v1/workspaces/${workspaceId}/projects/${projectId}/lists`),
    enabled: !!workspaceId && !!projectId && enabled,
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
      onMutate: () => void playSound('task-archive'),
      ...opts,
    }),
    restore: useMutation({
      mutationFn: (taskId: string) => apiFetch(`${ws(workspaceId)}/tasks/${taskId}/restore`, { method: 'POST' }),
      ...opts,
    }),
    remove: useMutation({
      mutationFn: (taskId: string) => apiFetch(`${ws(workspaceId)}/tasks/${taskId}`, { method: 'DELETE' }),
      onMutate: () => void playSound('task-delete'),
      ...opts,
    }),
  };
}

/** Archivar, restaurar y eliminar proyectos completos. */
export function useProjectLifecycle(workspaceId: string | undefined) {
  const invalidate = useInvalidateWorkspace(workspaceId);
  const opts = { onSuccess: () => void invalidate() };
  return {
    // Archivar un proyecto pide escribir su nombre: se hace con useArchiveProject.
    restore: useMutation({
      mutationFn: (projectId: string) => apiFetch(`${ws(workspaceId)}/projects/${projectId}/restore`, { method: 'POST' }),
      ...opts,
    }),
    remove: useMutation({
      mutationFn: (projectId: string) => apiFetch(`${ws(workspaceId)}/projects/${projectId}`, { method: 'DELETE' }),
      onMutate: () => void playSound('task-delete'),
      ...opts,
    }),
  };
}

/** Archivar, restaurar y mandar a la Papelera una lista (con sus tareas). */
export function useListLifecycle(workspaceId: string | undefined) {
  const invalidate = useInvalidateWorkspace(workspaceId);
  const opts = { onSuccess: () => void invalidate() };
  const path = (projectId: string, listId: string) => `${ws(workspaceId)}/projects/${projectId}/lists/${listId}`;
  return {
    archive: useMutation({
      mutationFn: ({ projectId, listId }: { projectId: string; listId: string }) =>
        apiFetch<{ archivedTasks: number }>(`${path(projectId, listId)}/archive`, { method: 'POST' }),
      onMutate: () => void playSound('task-archive'),
      ...opts,
    }),
    restore: useMutation({
      mutationFn: ({ projectId, listId }: { projectId: string; listId: string }) =>
        apiFetch(`${path(projectId, listId)}/restore`, { method: 'POST' }),
      ...opts,
    }),
    remove: useMutation({
      mutationFn: ({ projectId, listId }: { projectId: string; listId: string }) =>
        apiFetch(path(projectId, listId), { method: 'DELETE' }),
      onMutate: () => void playSound('task-delete'),
      ...opts,
    }),
  };
}
