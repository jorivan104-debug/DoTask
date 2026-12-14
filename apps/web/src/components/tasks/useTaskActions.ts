import { Archive, ArchiveRestore, Ban, Trash2 } from 'lucide-react';
import { useTaskLifecycle } from '../../hooks/useArchive';
import { showUndo } from '../../lib/undo';
import type { ActionItem } from '../common/ActionMenu';

interface TaskRef {
  id: string;
  title: string;
  archivedAt?: string | null;
  archiveReason?: string | null;
}

/**
 * Acciones de una tarea, iguales en la fila y en el panel de detalle:
 * archivar y cancelar (con «Deshacer»), restaurar y eliminar para siempre.
 */
export function useTaskActions(workspaceId: string, task: TaskRef, onRemoved?: () => void): ActionItem[] {
  const lifecycle = useTaskLifecycle(workspaceId);
  const archived = !!task.archivedAt;
  const restore = () => lifecycle.restore.mutateAsync(task.id);
  // Archivada con su proyecto: solo lectura, sin acciones.
  if (task.archiveReason === 'project') return [];

  return [
    {
      label: 'Archivar',
      icon: Archive,
      hidden: archived,
      onSelect: async () => {
        await lifecycle.archive.mutateAsync({ taskId: task.id, reason: 'archived' });
        onRemoved?.();
        showUndo(`«${task.title}» se archivó`, restore);
      },
    },
    {
      label: 'Cancelar tarea',
      icon: Ban,
      hidden: archived,
      onSelect: async () => {
        await lifecycle.archive.mutateAsync({ taskId: task.id, reason: 'cancelled' });
        onRemoved?.();
        showUndo(`«${task.title}» se canceló`, restore);
      },
    },
    {
      label: 'Restaurar',
      icon: ArchiveRestore,
      hidden: !archived,
      onSelect: async () => {
        await restore();
        showUndo(`«${task.title}» volvió a su lista`);
      },
    },
    {
      label: 'Eliminar',
      icon: Trash2,
      danger: true,
      confirm: `¿Eliminar «${task.title}» para siempre? Se borran sus pasos y enlaces y no se puede deshacer.`,
      onSelect: async () => {
        await lifecycle.remove.mutateAsync(task.id);
        onRemoved?.();
        showUndo(`«${task.title}» se eliminó`);
      },
    },
  ];
}
