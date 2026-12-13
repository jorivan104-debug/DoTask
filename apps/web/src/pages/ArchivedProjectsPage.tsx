import { Link, useParams } from 'react-router-dom';
import { Archive, FolderClosed } from 'lucide-react';
import { useArchivedProjects } from '../hooks/useArchive';
import { formatShortDate } from '../lib/day';
import { projectDetailPath } from '../lib/workspacePaths';
import RestoreProjectButton from '../components/archive/RestoreProjectButton';

/** Proyectos archivados del espacio: verlos y reactivarlos. */
export default function ArchivedProjectsPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const q = useArchivedProjects(workspaceId);
  if (!workspaceId) return null;

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 md:px-8">
      <header className="mb-2 flex items-center gap-3">
        <Archive className="h-7 w-7 shrink-0 text-amber-600" aria-hidden />
        <h1 className="text-2xl font-semibold text-gray-900">Proyectos archivados</h1>
      </header>
      <p className="mb-6 text-sm text-gray-600">
        Están inactivos: no aparecen en la barra lateral, en Mi día ni en las notificaciones. Al reactivarlos vuelven
        tal como estaban, con todas sus tareas.
      </p>

      {q.isPending && <p className="text-sm text-gray-500">Cargando…</p>}
      {q.isError && <p className="text-sm text-red-600">No se pudieron cargar los proyectos archivados.</p>}
      {q.data && q.data.length === 0 && (
        <p className="mt-10 text-center text-sm text-gray-500">No hay proyectos archivados.</p>
      )}

      <ul className="space-y-2">
        {q.data?.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-lg bg-white px-4 py-3 shadow-sm ring-1 ring-gray-200">
            <FolderClosed className="h-5 w-5 shrink-0 text-gray-400" aria-hidden />
            <div className="min-w-0 flex-1">
              <Link to={projectDetailPath(workspaceId, p.id)} className="block truncate font-medium text-gray-900 hover:text-blue-700">
                {p.name}
              </Link>
              <p className="text-xs text-gray-500">
                Archivado el {formatShortDate(p.archivedAt)}
                {p.archivedBy && ` por ${p.archivedBy.displayName}`} · {p.listCount}{' '}
                {p.listCount === 1 ? 'lista' : 'listas'} · {p.taskCount} {p.taskCount === 1 ? 'tarea' : 'tareas'}
              </p>
            </div>
            <RestoreProjectButton workspaceId={workspaceId} projectId={p.id} taskCount={p.taskCount} />
          </li>
        ))}
      </ul>
    </div>
  );
}
