import { useDroppable } from '@dnd-kit/core';
import type { DragData } from './DragProvider';

/** Lista de la barra lateral donde se puede soltar una tarea para moverla allí. */
export default function ListDropTarget({ listId, name, children }: { listId: string; name: string; children: React.ReactNode }) {
  const { setNodeRef, isOver, active } = useDroppable({
    id: `drop-list:${listId}`,
    data: { type: 'list', listId, name } satisfies DragData,
  });
  const dragged = active?.data.current as DragData | undefined;
  const canDrop = dragged?.type === 'task' && dragged.listId !== listId;
  return (
    <li ref={setNodeRef} className={`rounded-md transition ${canDrop && isOver ? 'bg-blue-100 ring-2 ring-blue-400' : ''}`}>
      {children}
    </li>
  );
}
