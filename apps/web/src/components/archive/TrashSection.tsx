import type { UseQueryResult } from '@tanstack/react-query';
import { FolderOpen, ListTodo, RotateCcw, Square, Trash2 } from 'lucide-react';
import ActionMenu from '../common/ActionMenu';
import { daysLeftLabel, useTrashActions, type TrashContents, type TrashKind } from '../../hooks/useTrash';
import { formatShortDate } from '../../lib/day';
import { showUndo } from '../../lib/undo';

type Props = { workspaceId: string; query: UseQueryResult<TrashContents> };

type Row = { kind: TrashKind; id: string; name: string; detail: string; deletedAt: string; by: string | null; daysLeft: number; canPurge: boolean };

const ICONS = { project: FolderOpen, list: ListTodo, task: Square } as const;

/** La Papelera: restaurar, eliminar definitivamente o vaciarla. */
export default function TrashSection({ workspaceId, query }: Props) {
  const actions = useTrashActions(workspaceId);
  const data = query.data;

  if (query.isPending) return <p className="text-sm text-gray-500">Cargando la Papelera…</p>;
  if (query.isError || !data) return <p className="text-sm text-red-600">No se pudo cargar la Papelera.</p>;

  const rows: Row[] = [
    ...data.projects.map((p) => ({
      kind: 'project' as const,
      id: p.id,
      name: p.name,
      detail: `Proyecto · ${p.listCount} ${p.listCount === 1 ? 'lista' : 'listas'}`,
      deletedAt: p.deletedAt,
      by: p.deletedBy?.displayName ?? null,
      daysLeft: p.daysLeft,
      canPurge: data.canDeleteProjects,
    })),
    ...data.lists.map((l) => ({
      kind: 'list' as const,
      id: l.id,
      name: l.name,
      detail: `Lista de ${l.project.name} · ${l.taskCount} ${l.taskCount === 1 ? 'tarea' : 'tareas'}`,
      deletedAt: l.deletedAt,
      by: l.deletedBy?.displayName ?? null,
      daysLeft: l.daysLeft,
      canPurge: true,
    })),
    ...data.tasks.map((t) => ({
      kind: 'task' as const,
      id: t.id,
      name: t.title,
      detail: `${t.list.project.name} · ${t.list.name}`,
      deletedAt: t.deletedAt,
      by: t.deletedBy?.displayName ?? null,
      daysLeft: t.daysLeft,
      canPurge: true,
    })),
  ].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));

  if (rows.length === 0) {
    return (
      <p className="rounded-md bg-white px-4 py-6 text-center text-sm text-gray-500 ring-1 ring-gray-200">
        La Papelera está vacía. Lo que elimines aparecerá aquí durante 30 días.
      </p>
    );
  }

  const emptyTrash = async () => {
    const result = await actions.empty.mutateAsync();
    showUndo(result.keptProjects && data.projects.length ? 'Papelera vaciada. Los proyectos solo los puede eliminar el dueño del espacio.' : 'Papelera vaciada');
  };

  return (
    <section aria-label="Papelera">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-sm text-gray-500">
          {rows.length} {rows.length === 1 ? 'elemento' : 'elementos'}
        </p>
        <ActionMenu
          label="Acciones de la Papelera"
          items={[
            {
              label: 'Vaciar papelera',
              icon: Trash2,
              danger: true,
              confirm: '¿Eliminar para siempre todo lo que hay en la Papelera? No se puede deshacer.',
              onSelect: emptyTrash,
            },
          ]}
        />
      </div>
      <ul className="space-y-1.5">
        {rows.map((r) => {
          const Icon = ICONS[r.kind];
          return (
            <li key={`${r.kind}-${r.id}`} className="flex items-center gap-3 rounded-md bg-white px-3 py-2.5 shadow-sm ring-1 ring-gray-200">
              <Icon className="h-[18px] w-[18px] shrink-0 text-gray-400" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-gray-900">{r.name}</p>
                <p className="mt-0.5 flex flex-wrap gap-x-1.5 text-xs text-gray-500">
                  <span>{r.detail}</span>
                  <span aria-hidden>·</span>
                  <span>
                    Eliminado el {formatShortDate(r.deletedAt)}
                    {r.by ? ` por ${r.by}` : ''}
                  </span>
                  <span aria-hidden>·</span>
                  <span className={r.daysLeft <= 3 ? 'font-medium text-red-600' : ''}>{daysLeftLabel(r.daysLeft)}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => actions.restore.mutate({ kind: r.kind, id: r.id }, { onSuccess: () => showUndo(`«${r.name}» se restauró`) })}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-blue-700 hover:bg-blue-50"
              >
                <RotateCcw className="h-4 w-4" aria-hidden />
                <span className="hidden sm:inline">Restaurar</span>
              </button>
              {r.canPurge && (
                <ActionMenu
                  label={`Acciones de ${r.name}`}
                  items={[
                    {
                      label: 'Eliminar definitivamente',
                      icon: Trash2,
                      danger: true,
                      confirm: `¿Eliminar «${r.name}» para siempre? No se puede deshacer.`,
                      onSelect: () => actions.purge.mutateAsync({ kind: r.kind, id: r.id }),
                    },
                  ]}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
