import { useMutation, useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { playSound } from '../lib/sounds';
import { useInvalidateWorkspace } from './useSmartLists';

export type TrashKind = 'task' | 'list' | 'project';

type By = { id: string; displayName: string } | null;

export interface TrashContents {
  canDeleteProjects: boolean;
  projects: { id: string; name: string; deletedAt: string; deletedBy: By; listCount: number; daysLeft: number }[];
  lists: { id: string; name: string; deletedAt: string; deletedBy: By; project: { id: string; name: string }; taskCount: number; daysLeft: number }[];
  tasks: {
    id: string;
    title: string;
    status: string;
    deletedAt: string;
    deletedBy: By;
    list: { id: string; name: string; project: { id: string; name: string } };
    daysLeft: number;
  }[];
}

const PATH: Record<TrashKind, string> = { task: 'tasks', list: 'lists', project: 'projects' };
const base = (workspaceId: string | undefined) => `/v1/workspaces/${workspaceId}/trash`;

/** La Papelera del espacio (y si el usuario puede eliminar proyectos). */
export function useTrash(workspaceId: string | undefined) {
  return useQuery({
    queryKey: ['workspace', workspaceId, 'trash'],
    queryFn: () => apiFetch<TrashContents>(base(workspaceId)),
    enabled: !!workspaceId,
  });
}

/** Restaurar, eliminar definitivamente y vaciar la Papelera. */
export function useTrashActions(workspaceId: string | undefined) {
  const invalidate = useInvalidateWorkspace(workspaceId);
  const opts = { onSuccess: () => void invalidate() };
  return {
    restore: useMutation({
      mutationFn: ({ kind, id }: { kind: TrashKind; id: string }) =>
        apiFetch(`${base(workspaceId)}/${PATH[kind]}/${id}/restore`, { method: 'POST' }),
      onMutate: () => void playSound('undo'),
      ...opts,
    }),
    purge: useMutation({
      mutationFn: ({ kind, id }: { kind: TrashKind; id: string }) =>
        apiFetch(`${base(workspaceId)}/${PATH[kind]}/${id}`, { method: 'DELETE' }),
      onMutate: () => void playSound('task-delete'),
      ...opts,
    }),
    empty: useMutation({
      mutationFn: () =>
        apiFetch<{ tasks: number; lists: number; projects: number; keptProjects: boolean }>(base(workspaceId), { method: 'DELETE' }),
      onMutate: () => void playSound('task-delete'),
      ...opts,
    }),
  };
}

/** «Quedan 3 días», «Último día». */
export function daysLeftLabel(days: number): string {
  if (days <= 1) return 'Último día';
  return `Quedan ${days} días`;
}
