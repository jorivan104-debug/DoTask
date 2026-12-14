import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, Ban, FolderOpen, ListTodo, Trash2 } from 'lucide-react';
import { useDayContext } from '../hooks/useDayContext';
import {
  useArchive,
  useListLifecycle,
  useProjectLifecycle,
  type ArchivedList,
  type ArchivedProject,
  type ArchiveContents,
} from '../hooks/useArchive';
import { useTrash, useTrashActions } from '../hooks/useTrash';
import TrashSection from '../components/archive/TrashSection';
import { formatShortDate } from '../lib/day';
import { showUndo } from '../lib/undo';
import ActionMenu from '../components/common/ActionMenu';
import { useTaskActions } from '../components/tasks/useTaskActions';
import { TASK_PARAM } from '../components/tasks/TaskRow';

type TaskFilter = 'all' | 'archived' | 'cancelled';
const FILTERS: { value: TaskFilter; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'archived', label: 'Archivadas' },
  { value: 'cancelled', label: 'Canceladas' },
];

const TABS = [
  { value: 'archive', label: 'Archivo', icon: Archive },
  { value: 'trash', label: 'Papelera', icon: Trash2 },
] as const;

/**
 * «Archivo» del espacio: lo que se quitó de la vista principal sin borrarlo, y la
 * Papelera (lo eliminado, que se restaura durante 30 días).
 */
export default function ArchivePage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const ctx = useDayContext();
  const archiveQ = useArchive(workspaceId, ctx);
  const trashQ = useTrash(workspaceId);
  const [filter, setFilter] = useState<TaskFilter>('all');
  const [params, setParams] = useSearchParams();
  const tab = params.get('ver') === 'papelera' ? 'trash' : 'archive';
  const trashCount = trashQ.data ? trashQ.data.projects.length + trashQ.data.lists.length + trashQ.data.tasks.length : 0;

  const selectTab = (value: (typeof TABS)[number]['value']) => {
    const next = new URLSearchParams(params);
    if (value === 'trash') next.set('ver', 'papelera');
    else next.delete('ver');
    setParams(next);
  };

  if (!workspaceId) return null;
  const data = archiveQ.data;
  const tasks = (data?.tasks ?? []).filter((t) => filter === 'all' || t.archiveReason === filter);
  const cancelled = data?.tasks.filter((t) => t.archiveReason === 'cancelled').length ?? 0;

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 md:px-8">
      <header className="mb-6 flex items-center gap-3">
        <Archive className="h-7 w-7 shrink-0 text-gray-500" aria-hidden />
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Archivo</h1>
          <p className="text-sm text-gray-500">
            {tab === 'trash'
              ? 'Lo que eliminaste. Se puede restaurar durante 30 días; después se borra para siempre.'
              : 'Proyectos, listas y tareas que quitaste de la vista principal. Puedes restaurarlos cuando quieras.'}
          </p>
        </div>
      </header>

      <div className="mb-6 flex gap-1 border-b border-gray-200" role="tablist" aria-label="Archivo o Papelera">
        {TABS.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => selectTab(value)}
            className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm ${
              tab === value ? 'border-blue-600 font-semibold text-blue-800' : 'border-transparent text-gray-600 hover:text-gray-900'
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden />
            {label}
            {value === 'trash' && trashCount > 0 && <span className="rounded-full bg-gray-100 px-1.5 text-xs text-gray-600">{trashCount}</span>}
          </button>
        ))}
      </div>

      {tab === 'trash' && <TrashSection workspaceId={workspaceId} query={trashQ} />}

      {tab === 'archive' && archiveQ.isPending && <p className="text-sm text-gray-500">Cargando archivo…</p>}
      {tab === 'archive' && archiveQ.isError && <p className="text-sm text-red-600">No se pudo cargar el archivo.</p>}

      {tab === 'archive' && data && (
        <>
          <section aria-labelledby="proyectos-archivados">
            <h2 id="proyectos-archivados" className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">
              Proyectos archivados · {data.projects.length}
            </h2>
            {data.projects.length === 0 ? (
              <p className="rounded-md bg-white px-4 py-3 text-sm text-gray-500 ring-1 ring-gray-200">
                No hay proyectos archivados. Para archivar uno, ábrelo y usa el menú «⋯».
              </p>
            ) : (
              <ul className="space-y-2">
                {data.projects.map((p) => (
                  <ArchivedProjectRow key={p.id} workspaceId={workspaceId} project={p} canDelete={!!trashQ.data?.canDeleteProjects} />
                ))}
              </ul>
            )}
          </section>

          {data.lists.length > 0 && (
            <section className="mt-8" aria-labelledby="listas-archivadas">
              <h2 id="listas-archivadas" className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">
                Listas archivadas · {data.lists.length}
              </h2>
              <ul className="space-y-2">
                {data.lists.map((l) => (
                  <ArchivedListRow key={l.id} workspaceId={workspaceId} list={l} />
                ))}
              </ul>
            </section>
          )}

          <section className="mt-8" aria-labelledby="tareas-archivadas">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 id="tareas-archivadas" className="text-sm font-semibold uppercase tracking-wide text-gray-500">
                Tareas · {data.tasks.length}
              </h2>
              <div className="flex rounded-md bg-gray-100 p-0.5 text-sm" role="tablist" aria-label="Filtrar tareas">
                {FILTERS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    role="tab"
                    aria-selected={filter === f.value}
                    onClick={() => setFilter(f.value)}
                    className={`rounded px-3 py-1 ${
                      filter === f.value ? 'bg-white font-semibold text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    {f.label}
                    {f.value === 'cancelled' && cancelled > 0 ? ` (${cancelled})` : ''}
                  </button>
                ))}
              </div>
            </div>
            {tasks.length === 0 ? (
              <p className="rounded-md bg-white px-4 py-3 text-sm text-gray-500 ring-1 ring-gray-200">
                {filter === 'cancelled'
                  ? 'No hay tareas canceladas.'
                  : 'No hay tareas archivadas. Usa el menú «⋯» de una tarea para archivarla o cancelarla.'}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {tasks.map((t) => (
                  <ArchivedTaskRow key={t.id} workspaceId={workspaceId} task={t} />
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function ArchivedListRow({ workspaceId, list }: { workspaceId: string; list: ArchivedList }) {
  const lifecycle = useListLifecycle(workspaceId);
  const trash = useTrashActions(workspaceId);
  const target = { projectId: list.project.id, listId: list.id };
  const restore = async () => {
    await lifecycle.restore.mutateAsync(target);
    showUndo(`«${list.name}» volvió a «${list.project.name}»`);
  };

  return (
    <li className="flex items-center gap-3 rounded-md bg-white px-3 py-2.5 shadow-sm ring-1 ring-gray-200">
      <ListTodo className="h-5 w-5 shrink-0 text-gray-400" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-gray-900">{list.name}</p>
        <p className="text-xs text-gray-500">
          {list.project.name} · {list.taskCount} {list.taskCount === 1 ? 'tarea' : 'tareas'} · archivada el {formatShortDate(list.archivedAt)}
        </p>
      </div>
      <button
        type="button"
        onClick={() => void restore()}
        className="hidden items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-blue-700 hover:bg-blue-50 sm:inline-flex"
      >
        <ArchiveRestore className="h-4 w-4" aria-hidden />
        Restaurar
      </button>
      <ActionMenu
        label={`Acciones de ${list.name}`}
        items={[
          { label: 'Restaurar lista', icon: ArchiveRestore, onSelect: restore },
          {
            label: 'Mover a la Papelera',
            icon: Trash2,
            danger: true,
            onSelect: async () => {
              await lifecycle.remove.mutateAsync(target);
              showUndo(`«${list.name}» se movió a la Papelera`, () => trash.restore.mutateAsync({ kind: 'list', id: list.id }));
            },
          },
        ]}
      />
    </li>
  );
}

function ArchivedProjectRow({ workspaceId, project, canDelete }: { workspaceId: string; project: ArchivedProject; canDelete: boolean }) {
  const lifecycle = useProjectLifecycle(workspaceId);
  const trash = useTrashActions(workspaceId);
  const restore = async () => {
    await lifecycle.restore.mutateAsync(project.id);
    showUndo(`«${project.name}» volvió a la barra lateral`);
  };

  return (
    <li className="flex items-center gap-3 rounded-md bg-white px-3 py-2.5 shadow-sm ring-1 ring-gray-200">
      <FolderOpen className="h-5 w-5 shrink-0 text-gray-400" aria-hidden />
      <Link to={`/workspaces/${workspaceId}/p/${project.id}`} className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-gray-900 hover:underline">{project.name}</p>
        <p className="text-xs text-gray-500">
          {project.listCount} {project.listCount === 1 ? 'lista' : 'listas'} · {project.taskCount}{' '}
          {project.taskCount === 1 ? 'tarea' : 'tareas'} · archivado el {formatShortDate(project.archivedAt)}
        </p>
      </Link>
      <button
        type="button"
        onClick={() => void restore()}
        className="hidden items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-blue-700 hover:bg-blue-50 sm:inline-flex"
      >
        <ArchiveRestore className="h-4 w-4" aria-hidden />
        Restaurar
      </button>
      <ActionMenu
        label={`Acciones de ${project.name}`}
        items={[
          { label: 'Restaurar proyecto', icon: ArchiveRestore, onSelect: restore },
          {
            label: 'Mover a la Papelera',
            icon: Trash2,
            danger: true,
            // Solo el dueño del espacio elimina proyectos; los demás pueden archivarlos.
            hidden: !canDelete,
            confirm: `¿Mover «${project.name}» a la Papelera con sus ${project.listCount} listas y ${project.taskCount} tareas? Se podrá restaurar durante 30 días.`,
            onSelect: async () => {
              await lifecycle.remove.mutateAsync(project.id);
              showUndo(`«${project.name}» se movió a la Papelera`, () => trash.restore.mutateAsync({ kind: 'project', id: project.id }));
            },
          },
        ]}
      />
    </li>
  );
}

function ArchivedTaskRow({ workspaceId, task }: { workspaceId: string; task: ArchiveContents['tasks'][number] }) {
  const [params, setParams] = useSearchParams();
  const actions = useTaskActions(workspaceId, task);
  const restore = actions.find((a) => a.label === 'Restaurar')!;
  const cancelled = task.archiveReason === 'cancelled';

  const open = () => {
    const next = new URLSearchParams(params);
    next.set(TASK_PARAM, task.id);
    setParams(next);
  };

  return (
    <li className="flex items-center gap-3 rounded-md bg-white px-3 py-2.5 shadow-sm ring-1 ring-gray-200">
      {cancelled ? (
        <Ban className="h-[18px] w-[18px] shrink-0 text-red-500" aria-label="Cancelada" />
      ) : (
        <Archive className="h-[18px] w-[18px] shrink-0 text-gray-400" aria-label="Archivada" />
      )}
      <button type="button" onClick={open} className="min-w-0 flex-1 text-left" aria-label={`Abrir ${task.title}`}>
        <p className={`truncate text-sm ${cancelled ? 'text-gray-500 line-through' : 'text-gray-900'}`}>{task.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-gray-500">
          <span className={`rounded px-1.5 py-px font-medium ${cancelled ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-700'}`}>
            {cancelled ? 'Cancelada' : 'Archivada'}
          </span>
          <span>
            {task.location.projectName} · {task.location.listName}
          </span>
          <span aria-hidden>·</span>
          <span>{formatShortDate(task.archivedAt)}</span>
        </p>
      </button>
      <button
        type="button"
        onClick={() => void restore.onSelect()}
        className="hidden items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-blue-700 hover:bg-blue-50 sm:inline-flex"
      >
        <ArchiveRestore className="h-4 w-4" aria-hidden />
        Restaurar
      </button>
      <ActionMenu label={`Acciones de ${task.title}`} items={actions} />
    </li>
  );
}
