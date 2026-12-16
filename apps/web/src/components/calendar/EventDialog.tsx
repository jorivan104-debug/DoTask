import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CalendarPlus, Trash2, X } from 'lucide-react';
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
/** La repetición que se reconoció en el título. */
const PARSED_RULE = 'parsed';

type NaturalDate = typeof import('../../lib/naturalDate');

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
  /** Regla que muestra «Repetir» como actual: la del evento o una que vino del título. */
  const [rule, setRule] = useState<Recurrence | null>(event?.recurrence ?? null);

  // Evento nuevo: el título entiende fechas («Reunión mañana de 3 a 4pm»), como «Agregar una tarea».
  const [natural, setNatural] = useState<NaturalDate | null>(null);
  const [ignored, setIgnored] = useState<string | null>(null);
  useEffect(() => {
    if (!event) void import('../../lib/naturalDate').then((mod) => setNatural(mod));
  }, [event]);
  const parsed = useMemo(
    () => (natural && draft && title.trim() && ignored !== title ? natural.parseEventQuickAdd(title, draft) : null),
    [natural, draft, title, ignored],
  );
  const preview = parsed && natural ? natural.describeEventQuickAdd(parsed) : null;

  // Lo que se ve y se guarda: lo reconocido manda mientras no se ignore.
  const shown = parsed
    ? {
        title: parsed.title,
        start: toLocalInput(parsed.start),
        end: toLocalInput(parsed.end),
        allDay: parsed.allDay,
        repeat: parsed.recurrence ? PARSED_RULE : repeat,
      }
    : { title: title.trim(), start, end, allDay, repeat };

  /** Al tocar a mano un campo, lo reconocido se queda fijo y el título queda limpio. */
  const freeze = () => {
    if (!parsed) return;
    setTitle(parsed.title);
    setStart(toLocalInput(parsed.start));
    setEnd(toLocalInput(parsed.end));
    setAllDay(parsed.allDay);
    if (parsed.recurrence) {
      setRule(parsed.recurrence);
      setRepeat(CURRENT_RULE);
    }
  };

  const invalid = !shown.title || new Date(shown.end) <= new Date(shown.start);
  const isBlock = !!event?.taskId;
  const usage = event && isBlock && event.originalEndAt ? blockUsage(event) : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid) return;
    const recurrenceChanged = shown.repeat !== initialRepeat || rule !== (event?.recurrence ?? null);
    const recurrence: Recurrence | null =
      shown.repeat === PARSED_RULE
        ? parsed!.recurrence
        : shown.repeat === CURRENT_RULE
          ? rule
          : shown.repeat === NO_REPEAT
            ? null
            : REPEAT_PRESETS[Number(shown.repeat)]!.value;
    onSave({
      calendarId,
      title: shown.title,
      startAt: new Date(shown.start).toISOString(),
      endAt: new Date(shown.end).toISOString(),
      allDay: shown.allDay,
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
          placeholder={event ? 'Añade un título' : 'Añade un título, p. ej. «Reunión mañana de 3 a 4pm»'}
          aria-label="Título"
          className="w-full border-b-2 border-gray-200 px-1 py-1.5 text-lg focus:border-blue-600 focus:outline-none"
        />
        {preview && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" aria-live="polite">
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-blue-50 px-2 py-0.5 text-blue-800">
              <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{preview}</span>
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
            <span className="min-w-0 truncate text-gray-500">«{parsed!.title}»</span>
          </div>
        )}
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
          <input
            type="checkbox"
            checked={shown.allDay}
            onChange={(e) => {
              freeze();
              setAllDay(e.target.checked);
            }}
          />
          Todo el día
        </label>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <label className="space-y-1">
            <span className="text-gray-500">Empieza</span>
            <input
              type="datetime-local"
              value={shown.start}
              onChange={(e) => {
                freeze();
                setStart(e.target.value);
              }} className="w-full rounded-md border border-gray-300 px-2 py-1.5" />
          </label>
          <label className="space-y-1">
            <span className="text-gray-500">Termina</span>
            <input
              type="datetime-local"
              value={shown.end}
              onChange={(e) => {
                freeze();
                setEnd(e.target.value);
              }} className="w-full rounded-md border border-gray-300 px-2 py-1.5" />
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
            <select
              value={shown.repeat}
              onChange={(e) => {
                freeze();
                setRepeat(e.target.value === PARSED_RULE ? CURRENT_RULE : e.target.value);
              }}
              className="w-full rounded-md border border-gray-300 px-2 py-1.5"
            >
              <option value={NO_REPEAT}>No se repite</option>
              {parsed?.recurrence && <option value={PARSED_RULE}>{describeRecurrence(parsed.recurrence)}</option>}
              {!parsed?.recurrence && rule && <option value={CURRENT_RULE}>{describeRecurrence(rule)}</option>}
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
        {new Date(shown.end) <= new Date(shown.start) && <p className="text-xs text-red-600">El fin debe ser posterior al inicio.</p>}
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
