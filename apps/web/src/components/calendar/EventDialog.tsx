import { useState } from 'react';
import { CalendarPlus, Trash2, X } from 'lucide-react';
import { blockUsage, EVENT_REMINDER_OPTIONS, formatMinutes, type CalendarDto, type CalendarEventDto } from '../../lib/calendarEvents';
import { describeRecurrence, REPEAT_PRESETS } from '../../lib/recurrence';
import { userTimeZone } from '../../lib/day';
import type { EventInput } from '../../hooks/useCalendar';
import type { Recurrence } from '../../hooks/useSmartLists';

export type EventDraft = { start: Date; end: Date; allDay: boolean };

type Props = {
  calendars: CalendarDto[];
  /** Evento existente (editar) o un hueco nuevo (crear). */
  event?: CalendarEventDto;
  draft?: EventDraft;
  busy: boolean;
  /** `recurrenceChanged`: si se tocó la regla de repetición (para preguntar a qué repeticiones afecta). */
  onSave: (input: EventInput, recurrenceChanged: boolean) => void;
  onDelete?: () => void;
  onOpenTask?: (taskId: string) => void;
  /** Con Google conectado: copiar (o actualizar la copia de) este evento en Google Calendar. */
  onCopyToGoogle?: () => void;
  copyingToGoogle?: boolean;
  onClose: () => void;
};

const pad = (n: number) => String(n).padStart(2, '0');
const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const NO_REPEAT = '';
const CURRENT_RULE = 'current';

/** Ventana rápida para crear o editar un evento, como la de Google Calendar. */
export default function EventDialog({ calendars, event, draft, busy, onSave, onDelete, onOpenTask, onCopyToGoogle, copyingToGoogle, onClose }: Props) {
  const personal = calendars.find((c) => c.personal) ?? calendars[0];
  const [title, setTitle] = useState(event?.title ?? '');
  const [calendarId, setCalendarId] = useState(event?.calendarId ?? personal?.id ?? '');
  const [start, setStart] = useState(toLocalInput(new Date(event?.startAt ?? draft!.start)));
  const [end, setEnd] = useState(toLocalInput(new Date(event?.endAt ?? draft!.end)));
  const [allDay, setAllDay] = useState(event?.allDay ?? draft?.allDay ?? false);
  const [location, setLocation] = useState(event?.location ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [reminder, setReminder] = useState(String(event?.reminders?.[0] ?? (event ? '' : '10')));
  const initialRepeat = event?.recurrence ? CURRENT_RULE : NO_REPEAT;
  const [repeat, setRepeat] = useState(initialRepeat);
  const invalid = !title.trim() || new Date(end) <= new Date(start);
  const isBlock = !!event?.taskId;
  const usage = event && isBlock && event.originalEndAt ? blockUsage(event) : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid) return;
    const recurrenceChanged = repeat !== initialRepeat;
    const recurrence: Recurrence | null =
      repeat === CURRENT_RULE ? (event?.recurrence ?? null) : repeat === NO_REPEAT ? null : REPEAT_PRESETS[Number(repeat)]!.value;
    onSave({
      calendarId,
      title: title.trim(),
      startAt: new Date(start).toISOString(),
      endAt: new Date(end).toISOString(),
      allDay,
      location: location.trim() || null,
      description: description.trim() || null,
      reminders: reminder ? [Number(reminder)] : [],
      ...(isBlock ? {} : { recurrence, ...(recurrence ? { timezone: event?.timezone ?? userTimeZone() } : {}) }),
    }, recurrenceChanged);
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-label={event ? 'Editar evento' : 'Nuevo evento'}>
      <form onSubmit={submit} className="w-full max-w-md space-y-3 rounded-xl bg-white p-4 shadow-xl">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-base font-semibold text-gray-900">
            {isBlock ? 'Tiempo para una tarea' : event ? 'Editar evento' : 'Nuevo evento'}
          </h2>
          {onDelete && (
            <button type="button" onClick={onDelete} disabled={busy} aria-label="Eliminar evento" className="rounded p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-600">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded p-1.5 text-gray-500 hover:bg-gray-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Añade un título"
          aria-label="Título"
          className="w-full border-b-2 border-gray-200 px-1 py-1.5 text-lg focus:border-blue-600 focus:outline-none"
        />
        {isBlock && (
          <div className="flex items-center gap-2 rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-900">
            <span className="flex-1">
              Bloque de la tarea «{event!.task?.title}»
              {usage ? ` · planeado ${formatMinutes(usage.planned)} · usado ${formatMinutes(usage.used)}` : ''}
            </span>
            {onOpenTask && (
              <button type="button" onClick={() => onOpenTask(event!.taskId!)} className="font-semibold hover:underline">
                Abrir tarea
              </button>
            )}
          </div>
        )}
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          Todo el día
        </label>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <label className="space-y-1">
            <span className="text-gray-500">Empieza</span>
            <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} className="w-full rounded-md border border-gray-300 px-2 py-1.5" />
          </label>
          <label className="space-y-1">
            <span className="text-gray-500">Termina</span>
            <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} className="w-full rounded-md border border-gray-300 px-2 py-1.5" />
          </label>
        </div>
        <label className="block space-y-1 text-sm">
          <span className="text-gray-500">Calendario</span>
          <select value={calendarId} onChange={(e) => setCalendarId(e.target.value)} className="w-full rounded-md border border-gray-300 px-2 py-1.5">
            {calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.personal ? c.name : `${c.name} (del espacio)`}
              </option>
            ))}
          </select>
        </label>
        {!isBlock && (
          <>
            <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Lugar" aria-label="Lugar" className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm" />
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Descripción" aria-label="Descripción" rows={2} className="w-full resize-y rounded-md border border-gray-300 px-2 py-1.5 text-sm" />
          </>
        )}
        {!isBlock && (
          <label className="block space-y-1 text-sm">
            <span className="text-gray-500">Repetir</span>
            <select value={repeat} onChange={(e) => setRepeat(e.target.value)} className="w-full rounded-md border border-gray-300 px-2 py-1.5">
              <option value={NO_REPEAT}>No se repite</option>
              {event?.recurrence && <option value={CURRENT_RULE}>{describeRecurrence(event.recurrence)}</option>}
              {REPEAT_PRESETS.map((p, i) => (
                <option key={p.label} value={String(i)}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block space-y-1 text-sm">
          <span className="text-gray-500">Aviso</span>
          <select value={reminder} onChange={(e) => setReminder(e.target.value)} className="w-full rounded-md border border-gray-300 px-2 py-1.5">
            {EVENT_REMINDER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        {new Date(end) <= new Date(start) && <p className="text-xs text-red-600">El fin debe ser posterior al inicio.</p>}
        <div className="flex items-center justify-end gap-2 pt-1">
          {onCopyToGoogle && event && (
            <button
              type="button"
              onClick={onCopyToGoogle}
              disabled={copyingToGoogle}
              title="Los cambios que hagas luego en DoTask se envían al volver a pulsar aquí"
              className="mr-auto inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-blue-700 hover:bg-blue-50 disabled:opacity-50"
            >
              <CalendarPlus className="h-4 w-4" aria-hidden />
              {event.externalId ? 'Actualizar en Google' : 'Copiar a Google'}
            </button>
          )}
          <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100">
            Cancelar
          </button>
          <button type="submit" disabled={invalid || busy} className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            Guardar
          </button>
        </div>
      </form>
    </div>
  );
}
