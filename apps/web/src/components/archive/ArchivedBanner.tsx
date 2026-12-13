import { Archive } from 'lucide-react';
import { formatShortDate } from '../../lib/day';
import RestoreProjectButton from './RestoreProjectButton';

/** Aviso de proyecto archivado con la opción de reactivarlo. */
export default function ArchivedBanner({
  workspaceId,
  projectId,
  archivedAt,
  by,
}: {
  workspaceId: string;
  projectId: string;
  archivedAt: string;
  by?: string | null;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
      <Archive className="h-5 w-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        Proyecto archivado el {formatShortDate(archivedAt)}
        {by ? ` por ${by}` : ''}. Sus tareas son de solo lectura.
      </span>
      <RestoreProjectButton workspaceId={workspaceId} projectId={projectId} />
    </div>
  );
}
