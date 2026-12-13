import { useMutation, useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { useInvalidateWorkspace } from './useSmartLists';

export interface ArchivedProject {
  id: string;
  name: string;
  description: string | null;
  archivedAt: string;
  archivedBy: { id: string; displayName: string } | null;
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
    onSuccess: () => void invalidate(),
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
