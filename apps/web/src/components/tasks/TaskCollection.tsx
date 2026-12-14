import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import type { SmartTask } from '../../hooks/useSmartLists';
import { PLANNED_GROUP_LABELS, plannedGroup, type DayContext, type PlannedGroup } from '../../lib/day';
import TaskRow from './TaskRow';
import TaskSection from './TaskSection';
import EmptyState from '../feedback/EmptyState';
import { useReorderHandler } from '../dnd/dragRegistry';

type Props = {
  workspaceId: string;
  ctx: DayContext;
  tasks: SmartTask[];
  /** Agrupar por fecha de vencimiento (vista Planeado). */
  groupByDue?: boolean;
  showList?: boolean;
  hideMyDayTag?: boolean;
  /** Proyecto archivado: filas sin acciones. */
  readOnly?: boolean;
  emptyText: string;
  /** Ordenar arrastrando las pendientes: id del contenedor y qué hacer con el orden nuevo. */
  reorder?: { containerId: string; onReorder: (ids: string[]) => void };
};

/** Tareas pendientes (agrupadas o no) y, al final, la sección plegable "Completadas". */
export default function TaskCollection({
  workspaceId,
  ctx,
  tasks,
  groupByDue = false,
  showList = true,
  hideMyDayTag = false,
  readOnly = false,
  emptyText,
  reorder,
}: Props) {
  const sortable = !!reorder && !groupByDue && !readOnly;
  useReorderHandler(sortable ? reorder!.containerId : null, (ids) => reorder?.onReorder(ids));
  const open = tasks.filter((t) => t.status !== 'completed');
  const done = tasks.filter((t) => t.status === 'completed');
  const row = (t: SmartTask) => (
    <TaskRow key={t.id} workspaceId={workspaceId} task={t} ctx={ctx} showList={showList} hideMyDayTag={hideMyDayTag} readOnly={readOnly} />
  );

  if (tasks.length === 0) {
    return <EmptyState title={emptyText} />;
  }

  let openContent: React.ReactNode;
  if (groupByDue) {
    const groups = new Map<PlannedGroup, SmartTask[]>();
    for (const t of open) {
      const g = plannedGroup(t.dueAt!);
      groups.set(g, [...(groups.get(g) ?? []), t]);
    }
    openContent = (Object.keys(PLANNED_GROUP_LABELS) as PlannedGroup[]).map((g) => (
      <TaskSection key={g} title={PLANNED_GROUP_LABELS[g]} count={groups.get(g)?.length ?? 0} tone={g === 'overdue' ? 'danger' : 'default'}>
        {groups.get(g)?.map(row)}
      </TaskSection>
    ));
  } else {
    const list = <ul className="mt-4 space-y-1.5">{open.map(row)}</ul>;
    openContent = sortable ? (
      <SortableContext id={reorder!.containerId} items={open.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        {list}
      </SortableContext>
    ) : (
      list
    );
  }

  return (
    <>
      {openContent}
      <TaskSection title="Completadas" count={done.length} defaultOpen={false}>
        {done.map(row)}
      </TaskSection>
    </>
  );
}
