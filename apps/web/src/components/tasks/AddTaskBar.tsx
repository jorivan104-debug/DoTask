import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Plus, X } from 'lucide-react';
import { type NewTaskInput, useCreateTaskInList, useNavigation, useToggleMyDay } from '../../hooks/useSmartLists';
import type { DayContext } from '../../lib/day';
import { readStored, writeStored } from '../../lib/storage';

type Props = {
  workspaceId: string;
  ctx: DayContext;
  /** Lista fija (vista de una lista). Si falta, se muestra un selector de lista. */
  listId?: string;
  /** Valores iniciales según la vista (p. ej. Importante → importancia alta). */
  defaults?: Omit<NewTaskInput, 'title'>;
  /** Agregar la tarea nueva a Mi día. */
  addToMyDay?: boolean;
};

const LAST_LIST_KEY = 'dotask.addTask.lastList';

type NaturalDate = typeof import('../../lib/naturalDate');

/**
 * Campo "Agregar una tarea" al estilo To Do. Entiende fechas en español («mañana 5pm»,
 * «el viernes», «cada lunes») y muestra lo reconocido antes de guardar; se puede ignorar.
 */
export default function AddTaskBar({ workspaceId, ctx, listId, defaults, addToMyDay = false }: Props) {
  const [title, setTitle] = useState('');
  /** Texto para el que el usuario quitó la fecha reconocida. */
  const [ignored, setIgnored] = useState<string | null>(null);
  // El intérprete de fechas (chrono-node) va en su propio archivo y se carga aparte.
  const [natural, setNatural] = useState<NaturalDate | null>(null);
  useEffect(() => {
    void import('../../lib/naturalDate').then((mod) => setNatural(mod));
  }, []);
  const parsed = useMemo(
    () => (natural && title.trim() && ignored !== title ? natural.parseQuickAdd(title) : null),
    [natural, title, ignored],
  );
  const preview = parsed && natural ? natural.describeQuickAdd(parsed) : null;
  const navQ = useNavigation(listId ? undefined : workspaceId);
  const createTask = useCreateTaskInList(workspaceId);
  const toggleMyDay = useToggleMyDay(workspaceId, ctx);

  const options = useMemo(
    () =>
      (navQ.data ?? []).flatMap((p) => p.lists.map((l) => ({ value: l.id, label: `${p.name} · ${l.name}` }))),
    [navQ.data],
  );
  const [selected, setSelected] = useState<string>(() => readStored(`${LAST_LIST_KEY}.${workspaceId}`, ''));
  const chosen = listId ?? (options.find((o) => o.value === selected) ?? options[0])?.value;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = title.trim();
    if (!value || !chosen) return;
    const fields = parsed && preview && natural ? { ...natural.quickAddFields(parsed), title: parsed.title } : { title: value };
    const created = await createTask.mutateAsync({
      listId: chosen,
      task: { ...defaults, ...fields, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    });
    if (addToMyDay) await toggleMyDay.mutateAsync({ taskId: created.id, add: true });
    setTitle('');
    setIgnored(null);
  };

  const busy = createTask.isPending || toggleMyDay.isPending;

  return (
    <form onSubmit={submit} className="rounded-md bg-white shadow-sm ring-1 ring-gray-200 focus-within:ring-2 focus-within:ring-blue-500">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <Plus className="h-5 w-5 shrink-0 text-blue-600" aria-hidden />
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Agregar una tarea"
          aria-label="Título de la nueva tarea"
          disabled={busy}
          className="min-w-0 flex-1 bg-transparent text-sm placeholder:text-blue-700 focus:outline-none focus:placeholder:text-gray-400"
        />
        {title.trim() && (
          <button
            type="submit"
            disabled={busy || !chosen}
            className="shrink-0 rounded-md bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Agregar
          </button>
        )}
      </div>
      {preview && (
        <div className="flex items-center gap-2 border-t border-gray-100 px-3 py-1.5 text-xs" aria-live="polite">
          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-blue-50 px-2 py-0.5 text-blue-800">
            <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate">{preview}</span>
            <button
              type="button"
              onClick={() => setIgnored(title)}
              aria-label="No es una fecha"
              title="No es una fecha"
              className="-mr-1 rounded-full p-0.5 hover:bg-blue-100"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
          <span className="truncate text-gray-500">«{parsed!.title}»</span>
        </div>
      )}
      {!listId && options.length > 1 && (
        <div className="flex items-center gap-2 border-t border-gray-100 px-3 py-1.5 text-xs text-gray-500">
          <label htmlFor="add-task-list">En la lista</label>
          <select
            id="add-task-list"
            value={chosen ?? ''}
            onChange={(e) => {
              setSelected(e.target.value);
              writeStored(`${LAST_LIST_KEY}.${workspaceId}`, e.target.value);
            }}
            className="min-w-0 flex-1 truncate rounded border-none bg-transparent py-0.5 text-gray-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {!listId && navQ.data && options.length === 0 && (
        <p className="border-t border-gray-100 px-3 py-1.5 text-xs text-amber-700">
          Crea primero una lista en la barra lateral.
        </p>
      )}
      {createTask.isError && (
        <p className="border-t border-gray-100 px-3 py-1.5 text-xs text-red-600">
          {(createTask.error as Error).message}
        </p>
      )}
    </form>
  );
}
