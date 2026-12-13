import { useEffect, useRef, useState } from 'react';
import { Archive, X } from 'lucide-react';
import { useArchivePreview, useArchiveProject } from '../../hooks/useArchive';

type Props = {
  workspaceId: string;
  projectId: string;
  projectName: string;
  onClose: () => void;
  onArchived: () => void;
};

const normalize = (s: string) => s.trim().toLocaleLowerCase('es');

/**
 * Confirmación de seguridad para archivar: explica qué pasará y exige escribir
 * el nombre del proyecto, para no archivar el equivocado por un clic.
 */
export default function ArchiveProjectDialog({ workspaceId, projectId, projectName, onClose, onArchived }: Props) {
  const preview = useArchivePreview(workspaceId, projectId);
  const archive = useArchiveProject(workspaceId);
  const [typed, setTyped] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const matches = normalize(typed) === normalize(projectName);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matches) return;
    await archive.mutateAsync({ projectId, confirmName: typed });
    onArchived();
  };

  const p = preview.data;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="archive-title">
      <button type="button" className="absolute inset-0 bg-black/40" onClick={onClose} aria-label="Cancelar" />
      <form onSubmit={submit} className="relative w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
        <button type="button" onClick={onClose} className="absolute right-3 top-3 rounded p-1 text-gray-400 hover:bg-gray-100" aria-label="Cerrar">
          <X className="h-5 w-5" />
        </button>
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <Archive className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 id="archive-title" className="text-lg font-semibold text-gray-900">
              ¿Seguro que deseas archivar este proyecto?
            </h2>
            <p className="mt-1 truncate text-sm font-medium text-gray-700">«{projectName}»</p>
          </div>
        </div>

        <ul className="mt-4 space-y-1.5 rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
          <li>
            {p ? (
              <>
                Se archivarán <strong>{p.taskCount} {p.taskCount === 1 ? 'tarea' : 'tareas'}</strong>
                {p.openTaskCount > 0 && <> ({p.openTaskCount} pendientes)</>} de {p.listCount}{' '}
                {p.listCount === 1 ? 'lista' : 'listas'}.
              </>
            ) : (
              'Calculando cuántas tareas se archivarán…'
            )}
          </li>
          <li>Las tareas quedan archivadas, no completadas: conservan su estado, pasos y notas.</li>
          <li>Dejarán de verse en la barra lateral, Mi día, las demás listas y las notificaciones.</li>
          <li>
            <strong>Se puede revertir:</strong> en «Proyectos archivados» puedes reactivarlo cuando quieras.
          </li>
        </ul>

        <label htmlFor="confirm-name" className="mt-4 block text-sm text-gray-700">
          Para confirmar, escribe el nombre del proyecto:
        </label>
        <input
          ref={inputRef}
          id="confirm-name"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={projectName}
          autoComplete="off"
          className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
        />
        {archive.isError && <p className="mt-2 text-sm text-red-600">{(archive.error as Error).message}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!matches || archive.isPending}
            className="rounded-md bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {archive.isPending ? 'Archivando…' : 'Archivar proyecto'}
          </button>
        </div>
      </form>
    </div>
  );
}
