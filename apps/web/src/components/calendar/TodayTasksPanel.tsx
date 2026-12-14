import { useEffect, useMemo, useRef } from 'react';
import { Draggable } from '@fullcalendar/interaction';
import { Check, GripVertical, TriangleAlert } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useDayContext } from '../../hooks/useDayContext';
import { useSmartList, useUpdateTask, type SmartTask } from '../../hooks/useSmartLists';
import { TASK_PARAM } from '../tasks/TaskRow';

type Props = { workspaceId: string; scheduledTaskIds: ReadonlySet<string> };

/**
 * «Tareas de hoy»: Mi día, las que vencen hoy y las vencidas. Se arrastran al
 * calendario para reservarles tiempo.
 */
export default function TodayTasksPanel({ workspaceId, scheduledTaskIds }: Props) {
  const ctx = useDayContext();
  const myDayQ = useSmartList(workspaceId, 'my-day', ctx);
  const plannedQ = useSmartList(workspaceId, 'planned', ctx);
  const update = useUpdateTask(workspaceId);
  const [, setParams] = useSearchParams();
  const listRef = useRef<HTMLUListElement>(null);

  const tasks = useMemo(() => {
    const byId = new Map<string, SmartTask>();
    for (const t of myDayQ.data ?? []) byId.set(t.id, t);
    for (const t of plannedQ.data ?? []) {
      if (t.status !== 'completed' && t.dueAt && t.dueAt < ctx.dayEnd) byId.set(t.id, t);
    }
    return [...byId.values()].sort((a, b) => Number(a.status === 'completed') - Number(b.status === 'completed'));
  }, [myDayQ.data, plannedQ.data, ctx.dayEnd]);

  useEffect(() => {
    if (!listRef.current) return;
    const draggable = new Draggable(listRef.current, {
      itemSelector: '[data-task-id]',
      eventData: (el) => ({
        title: el.getAttribute('data-title') ?? '',
        duration: '01:00',
        create: true,
        extendedProps: { taskId: el.getAttribute('data-task-id') },
      }),
    });
    return () => draggable.destroy();
  }, []);

  const open = (taskId: string) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.set(TASK_PARAM, taskId);
      return next;
    });

  return (
    <section aria-labelledby="today-tasks" className="flex min-h-0 flex-col">
      <h2 id="today-tasks" className="px-1 pb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
        Tareas de hoy
      </h2>
      <ul ref={listRef} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
        {tasks.map((t) => {
          const done = t.status === 'completed';
          const overdue = !done && !!t.dueAt && t.dueAt < ctx.dayStart;
          return (
            <li
              key={t.id}
              data-task-id={done ? undefined : t.id}
              data-title={t.title}
              className={`group flex items-center gap-2 rounded-lg bg-white px-2 py-2 text-sm ring-1 ring-gray-200 ${
                done ? 'opacity-60' : 'cursor-grab active:cursor-grabbing'
              }`}
            >
              <button
                type="button"
                onClick={() => update.mutate({ taskId: t.id, patch: { status: done ? 'not_started' : 'completed' } })}
                aria-label={done ? `Desmarcar «${t.title}»` : `Completar «${t.title}»`}
                className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${
                  done ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-400 hover:border-blue-600'
                }`}
              >
                {done && <Check className="h-3 w-3" />}
              </button>
              <button type="button" onClick={() => open(t.id)} className={`min-w-0 flex-1 truncate text-left ${done ? 'line-through' : ''}`}>
                {t.title}
              </button>
              {overdue && <TriangleAlert className="h-4 w-4 shrink-0 text-red-600" aria-label="Vencida" />}
              {scheduledTaskIds.has(t.id) && <span className="shrink-0 text-xs text-blue-700">reservada</span>}
              {!done && <GripVertical className="h-4 w-4 shrink-0 text-gray-300 group-hover:text-gray-500" aria-hidden />}
            </li>
          );
        })}
      </ul>
      {!tasks.length && !myDayQ.isPending && (
        <p className="px-1 text-sm text-gray-500">No tienes tareas para hoy. Añádelas a Mi día.</p>
      )}
      <p className="mt-3 px-1 text-xs text-gray-500">Arrastra una tarea al calendario para reservarle tiempo.</p>
    </section>
  );
}
