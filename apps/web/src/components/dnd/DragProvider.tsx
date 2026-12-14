import { useCallback, useMemo, useRef, useState } from 'react';
import { RegistryContext, type ReorderHandler } from './dragRegistry';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { GripVertical } from 'lucide-react';
import { moveId } from '../../lib/reorder';

/** Qué se arrastra y sobre qué se suelta (va en `data` de dnd-kit). */
export type DragData =
  | { type: 'task'; title: string; listId: string; sortable?: { containerId: string; items: string[] } }
  | { type: 'step'; title: string; sortable?: { containerId: string; items: string[] } }
  | { type: 'list'; listId: string; name: string };

export type MoveTask = { taskId: string; title: string; fromListId: string; toListId: string; toListName: string };
type MoveHandler = (move: MoveTask) => void;

const labelOf = (data: unknown) => {
  const d = data as DragData | undefined;
  if (!d) return 'el elemento';
  return d.type === 'list' ? `la lista «${d.name}»` : `«${d.title}»`;
};

const announcements: Announcements = {
  onDragStart: ({ active }) => `Tomaste ${labelOf(active.data.current)}. Usa las flechas para moverlo y espacio para soltarlo.`,
  onDragOver: ({ active, over }) => (over ? `${labelOf(active.data.current)} está sobre ${labelOf(over.data.current)}.` : `${labelOf(active.data.current)} no está sobre ningún sitio.`),
  onDragEnd: ({ active, over }) => (over ? `Soltaste ${labelOf(active.data.current)} sobre ${labelOf(over.data.current)}.` : `Soltaste ${labelOf(active.data.current)}.`),
  onDragCancel: ({ active }) => `Cancelaste el arrastre de ${labelOf(active.data.current)}.`,
};

/**
 * Contexto único de arrastre para la barra lateral y el contenido: ordenar tareas,
 * pasos y Mi día, y soltar una tarea sobre una lista de la barra lateral para moverla.
 * Con ratón hay que mover 6 px (así un clic sigue abriendo la tarea); con el dedo,
 * mantener pulsado un momento; con teclado, espacio y flechas.
 */
export default function DragProvider({ onMoveTask, children }: { onMoveTask: MoveHandler; children: React.ReactNode }) {
  const handlers = useRef(new Map<string, ReorderHandler>());
  const [dragging, setDragging] = useState<DragData | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const register = useCallback((containerId: string, handler: ReorderHandler) => {
    handlers.current.set(containerId, handler);
    return () => void handlers.current.delete(containerId);
  }, []);
  const registry = useMemo(() => ({ register }), [register]);

  const onDragStart = (e: DragStartEvent) => setDragging((e.active.data.current as DragData) ?? null);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    if (!over) return;
    const from = active.data.current as DragData | undefined;
    const to = over.data.current as (DragData & { sortable?: { containerId: string } }) | undefined;
    if (!from || !to) return;
    // Tarea soltada sobre otra lista de la barra lateral: se mueve allí.
    if (from.type === 'task' && to.type === 'list') {
      if (to.listId !== from.listId) {
        onMoveTask({ taskId: String(active.id), title: from.title, fromListId: from.listId, toListId: to.listId, toListName: to.name });
      }
      return;
    }
    if (from.type === 'list' || to.type !== from.type || !from.sortable) return;
    const container = from.sortable.containerId;
    if (to.sortable?.containerId !== container) return;
    const ids = moveId(from.sortable.items, String(active.id), String(over.id));
    if (ids) handlers.current.get(container)?.(ids);
  };

  return (
    <RegistryContext.Provider value={registry}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
        accessibility={{ announcements, screenReaderInstructions: { draggable: 'Para mover, pulsa espacio, usa las flechas y vuelve a pulsar espacio. Escape cancela.' } }}
      >
        {children}
        <DragOverlay dropAnimation={null}>
          {dragging && dragging.type !== 'list' && (
            <div className="flex max-w-xs items-center gap-2 rounded-md bg-white px-3 py-2 text-sm text-gray-900 shadow-lg ring-1 ring-blue-300">
              <GripVertical className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
              <span className="truncate">{dragging.title}</span>
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </RegistryContext.Provider>
  );
}
