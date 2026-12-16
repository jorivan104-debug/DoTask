/** Convierte lo que devuelve `GET /calendar` en eventos para la vista del calendario. */

import type { Recurrence } from '../hooks/useSmartLists';

export interface CalendarDto {
  id: string;
  name: string;
  color: string;
  ownerUserId: string | null;
  personal: boolean;
}

export interface CalendarEventDto {
  id: string;
  calendarId: string;
  title: string;
  description: string | null;
  location: string | null;
  startAt: string;
  endAt: string;
  originalEndAt: string | null;
  allDay: boolean;
  timezone: string | null;
  recurrence: Recurrence | null;
  /** Inicio que le toca por la regla a esta repetición (null si no se repite). */
  occurrenceStart: string | null;
  recurring: boolean;
  color: string | null;
  busy: boolean;
  reminders: number[];
  taskId: string | null;
  source: string;
  /** Id de la copia en Google Calendar, si se copió. */
  externalId?: string | null;
  task: { id: string; title: string; status: string; completedAt: string | null; list: { id: string; name: string } } | null;
}

export interface DueTaskDto {
  id: string;
  title: string;
  status: string;
  dueAt: string;
  importance: string;
  list: { id: string; name: string };
}

export interface CalendarRangeDto {
  calendars: CalendarDto[];
  events: CalendarEventDto[];
  tasks: DueTaskDto[];
}

export type CalendarItemKind = 'event' | 'block' | 'due-task' | 'google';

export interface CalendarItem {
  id: string;
  title: string;
  start: string;
  end?: string;
  allDay: boolean;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
  editable: boolean;
  classNames: string[];
  extendedProps: {
    kind: CalendarItemKind;
    eventId?: string;
    occurrenceStart?: string | null;
    taskId?: string;
    completed: boolean;
    calendarId?: string;
    recurring?: boolean;
    /** Eventos de Google: enlace para abrirlos allí. */
    htmlLink?: string | null;
  };
}

/** Colores de las categorías en hex (los mismos nombres que usa el API). */
export const CALENDAR_HEX: Record<string, { bg: string; text: string }> = {
  red: { bg: '#fee2e2', text: '#991b1b' },
  orange: { bg: '#ffedd5', text: '#9a3412' },
  yellow: { bg: '#fef9c3', text: '#854d0e' },
  green: { bg: '#dcfce7', text: '#166534' },
  teal: { bg: '#ccfbf1', text: '#115e59' },
  blue: { bg: '#dbeafe', text: '#1e40af' },
  purple: { bg: '#f3e8ff', text: '#6b21a8' },
  pink: { bg: '#fce7f3', text: '#9d174d' },
  gray: { bg: '#e5e7eb', text: '#1f2937' },
};

const colorOf = (name: string | null | undefined) => CALENDAR_HEX[name ?? ''] ?? CALENDAR_HEX.blue;

/**
 * Eventos y bloques de los calendarios visibles; las tareas con vencimiento salen arriba,
 * en «Todo el día», y no se pueden arrastrar (se reprograman desde la tarea).
 */
export function toCalendarItems(data: CalendarRangeDto, hidden: ReadonlySet<string> = new Set()): CalendarItem[] {
  const calendars = new Map(data.calendars.map((c) => [c.id, c]));
  const items: CalendarItem[] = [];
  for (const e of data.events) {
    if (hidden.has(e.calendarId)) continue;
    const isBlock = e.taskId !== null;
    const completed = isBlock && e.task?.status === 'completed';
    const color = colorOf(e.color ?? calendars.get(e.calendarId)?.color);
    items.push({
      id: occurrenceKey(e),
      title: e.title,
      start: e.startAt,
      end: e.endAt,
      allDay: e.allDay,
      backgroundColor: isBlock ? '#ffffff' : color.bg,
      borderColor: color.text,
      textColor: color.text,
      editable: true,
      classNames: [isBlock ? 'dt-block' : 'dt-event', ...(completed ? ['dt-done'] : [])],
      extendedProps: {
        kind: isBlock ? 'block' : 'event',
        eventId: e.id,
        occurrenceStart: e.occurrenceStart,
        taskId: e.taskId ?? undefined,
        completed,
        calendarId: e.calendarId,
        recurring: e.recurring,
      },
    });
  }
  if (!hidden.has(DUE_TASKS_CALENDAR)) {
    for (const t of data.tasks) {
      const completed = t.status === 'completed';
      items.push({
        id: `task-${t.id}`,
        title: t.title,
        start: localDayOf(t.dueAt),
        allDay: true,
        backgroundColor: '#ffffff',
        borderColor: '#9ca3af',
        textColor: '#374151',
        editable: false,
        classNames: ['dt-due', ...(completed ? ['dt-done'] : [])],
        extendedProps: { kind: 'due-task', taskId: t.id, completed },
      });
    }
  }
  return items;
}

/** Id único de cada repetición en la vista (las de una serie comparten el id del evento). */
export function occurrenceKey(e: Pick<CalendarEventDto, 'id' | 'occurrenceStart'>): string {
  return e.occurrenceStart ? `${e.id}@${e.occurrenceStart}` : e.id;
}

/** Opciones de aviso de un evento, en minutos antes del inicio. */
export const EVENT_REMINDER_OPTIONS = [
  { value: '', label: 'Sin aviso' },
  { value: '0', label: 'Al empezar' },
  { value: '5', label: '5 minutos antes' },
  { value: '10', label: '10 minutos antes' },
  { value: '30', label: '30 minutos antes' },
  { value: '60', label: '1 hora antes' },
  { value: '1440', label: '1 día antes' },
];

/** Al cambiar o borrar un evento que se repite: a qué repeticiones afecta (como en Google). */
export type EventScope = 'this' | 'following' | 'all';

export const EVENT_SCOPE_OPTIONS: { value: EventScope; label: string }[] = [
  { value: 'this', label: 'Este evento' },
  { value: 'following', label: 'Este evento y los siguientes' },
  { value: 'all', label: 'Todos los eventos' },
];

/** Qué opciones se ofrecen: si cambia la regla de repetición, «solo este» no tiene sentido. */
export function scopeOptionsFor(recurrenceChanged: boolean) {
  return recurrenceChanged ? EVENT_SCOPE_OPTIONS.filter((o) => o.value !== 'this') : EVENT_SCOPE_OPTIONS;
}

/** Id del «calendario» virtual de tareas con vencimiento (para mostrarlo u ocultarlo). */
export const DUE_TASKS_CALENDAR = 'due-tasks';

/** Fecha local AAAA-MM-DD de un instante (el vencimiento de una tarea se pinta en su día local). */
export function localDayOf(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Bloque por defecto al soltar una tarea en el calendario: 1 hora. */
export const DEFAULT_BLOCK_MS = 60 * 60 * 1000;

/** Minutos planeados y usados de un bloque recortado ("planeado 2 h · usado 1 h 20 min"). */
export function blockUsage(e: Pick<CalendarEventDto, 'startAt' | 'endAt' | 'originalEndAt'>) {
  const start = new Date(e.startAt).getTime();
  const used = Math.round((new Date(e.endAt).getTime() - start) / 60000);
  const planned = e.originalEndAt ? Math.round((new Date(e.originalEndAt).getTime() - start) / 60000) : used;
  return { planned, used };
}

export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Vistas del calendario (las de Google) y sus atajos de teclado. */
export const CALENDAR_VIEWS = {
  day: 'timeGridDay',
  fourDays: 'timeGridFourDay',
  week: 'timeGridWeek',
  month: 'dayGridMonth',
  agenda: 'listWeek',
} as const;

export type CalendarShortcut =
  | { type: 'view'; view: (typeof CALENDAR_VIEWS)[keyof typeof CALENDAR_VIEWS] }
  | { type: 'today' }
  | { type: 'prev' }
  | { type: 'next' }
  | { type: 'create' };

/**
 * Hueco para «Crear» sin hacer clic en el calendario, como en Google: la próxima hora en
 * punto si se está viendo hoy; si no, las 9:00 del día que se está viendo. Dura 1 h.
 */
export function newEventSlot(viewDate: Date, now = new Date()): { start: Date; end: Date; allDay: boolean } {
  const sameDay = viewDate.toDateString() === now.toDateString();
  const start = sameDay
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1)
    : new Date(viewDate.getFullYear(), viewDate.getMonth(), viewDate.getDate(), 9);
  return { start, end: new Date(start.getTime() + 3600_000), allDay: false };
}

/** C crear, T hoy, D día, X 4 días, W semana, M mes, A agenda, J/K siguiente/anterior. */
export function shortcutFor(key: string): CalendarShortcut | null {
  switch (key.toLowerCase()) {
    case 'c':
      return { type: 'create' };
    case 't':
      return { type: 'today' };
    case 'd':
      return { type: 'view', view: CALENDAR_VIEWS.day };
    case 'x':
      return { type: 'view', view: CALENDAR_VIEWS.fourDays };
    case 'w':
      return { type: 'view', view: CALENDAR_VIEWS.week };
    case 'm':
      return { type: 'view', view: CALENDAR_VIEWS.month };
    case 'a':
      return { type: 'view', view: CALENDAR_VIEWS.agenda };
    case 'j':
    case 'n':
      return { type: 'next' };
    case 'k':
    case 'p':
      return { type: 'prev' };
    default:
      return null;
  }
}

/** Casilla del calendario de Google en «Mis calendarios». */
export const GOOGLE_CALENDAR = 'google';

export interface GoogleEventDto {
  id: string;
  title: string;
  location: string | null;
  startAt: string;
  endAt: string;
  allDay: boolean;
  busy: boolean;
  htmlLink: string | null;
}

/**
 * Eventos de Google: solo lectura (se cambian en Google). Se omiten las copias de
 * eventos de DoTask para no verlos dos veces.
 */
export function toGoogleItems(events: GoogleEventDto[], copiedIds: ReadonlySet<string> = new Set()): CalendarItem[] {
  return events
    .filter((e) => !copiedIds.has(e.id))
    .map((e) => ({
      id: `google-${e.id}`,
      title: e.title,
      start: e.startAt,
      end: e.endAt,
      allDay: e.allDay,
      backgroundColor: '#e8f0fe',
      borderColor: '#1a73e8',
      textColor: '#174ea6',
      editable: false,
      classNames: ['dt-google'],
      extendedProps: { kind: 'google', completed: false, htmlLink: e.htmlLink },
    }));
}
