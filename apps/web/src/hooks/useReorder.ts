import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import type { DayContext } from '../lib/day';
import { applyOrder } from '../lib/reorder';
import type { SmartTask } from './useSmartLists';
import type { TaskDetail } from './useTaskDetail';
import { showUndo } from '../lib/undo';

/**
 * Guardar un orden nuevo: se aplica al momento en la caché (sin esperar al servidor)
 * y, si falla, se vuelve a pedir la vista y se avisa.
 */
function useOrderMutation<TData>(
  workspaceId: string | undefined,
  key: QueryKey,
  path: string,
  body: (ids: string[]) => unknown,
  reorder: (data: TData, ids: string[]) => TData,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => apiFetch(path, { method: 'PUT', body: JSON.stringify(body(ids)) }),
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData<TData>(key, (old) => (old ? reorder(old, ids) : old));
    },
    onError: () => showUndo('No se pudo guardar el orden.'),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['workspace', workspaceId] }),
  });
}

type ListTasksData = { tasks: SmartTask[] } & Record<string, unknown>;

/** Orden de las tareas de una lista. */
export function useReorderListTasks(workspaceId: string | undefined, listId: string | undefined, ctx: DayContext) {
  return useOrderMutation<ListTasksData>(
    workspaceId,
    ['workspace', workspaceId, 'list', listId, 'tasks', ctx.day],
    `/v1/workspaces/${workspaceId}/lists/${listId}/order`,
    (ids) => ({ ids }),
    (data, ids) => ({ ...data, tasks: applyOrder(data.tasks, ids) }),
  );
}

/** Orden personal de Mi día. */
export function useReorderMyDay(workspaceId: string | undefined, ctx: DayContext) {
  return useOrderMutation<SmartTask[]>(
    workspaceId,
    ['workspace', workspaceId, 'smart', 'my-day', ctx.day],
    `/v1/workspaces/${workspaceId}/my-day/order`,
    (ids) => ({ day: ctx.day, ids }),
    (data, ids) => applyOrder(data, ids),
  );
}

/** Orden de los pasos de una tarea. */
export function useReorderSteps(workspaceId: string | undefined, taskId: string) {
  return useOrderMutation<TaskDetail>(
    workspaceId,
    ['workspace', workspaceId, 'task', taskId],
    `/v1/workspaces/${workspaceId}/tasks/${taskId}/steps/order`,
    (ids) => ({ ids }),
    (data, ids) => ({ ...data, steps: applyOrder(data.steps, ids) }),
  );
}
