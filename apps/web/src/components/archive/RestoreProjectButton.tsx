import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useRestoreProject } from '../../hooks/useArchive';

type Props = {
  workspaceId: string;
  projectId: string;
  taskCount?: number;
  onRestored?: () => void;
  className?: string;
};

/** Reactivar con una confirmación breve: es lo opuesto a archivar y no pierde nada. */
export default function RestoreProjectButton({ workspaceId, projectId, taskCount, onRestored, className = '' }: Props) {
  const restore = useRestoreProject(workspaceId);
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className={`inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 ${className}`}
      >
        <RotateCcw className="h-4 w-4" aria-hidden />
        Reactivar
      </button>
    );
  }

  return (
    <span className={`inline-flex flex-wrap items-center gap-2 text-sm ${className}`}>
      <span className="text-gray-700">
        ¿Reactivar{taskCount !== undefined ? ` con sus ${taskCount} ${taskCount === 1 ? 'tarea' : 'tareas'}` : ''}?
      </span>
      <button
        type="button"
        disabled={restore.isPending}
        onClick={async () => {
          await restore.mutateAsync(projectId);
          setConfirming(false);
          onRestored?.();
        }}
        className="rounded-md bg-blue-600 px-3 py-1 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
      >
        {restore.isPending ? 'Reactivando…' : 'Sí, reactivar'}
      </button>
      <button type="button" onClick={() => setConfirming(false)} className="text-gray-500 hover:underline">
        Cancelar
      </button>
      {restore.isError && <span className="w-full text-red-600">{(restore.error as Error).message}</span>}
    </span>
  );
}
