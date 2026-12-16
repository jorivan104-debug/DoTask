import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import type FullCalendar from '@fullcalendar/react';
import type { DateSelectArg, EventClickArg, EventDropArg } from '@fullcalendar/core';
import type { EventReceiveArg, EventResizeDoneArg } from '@fullcalendar/interaction';
import { CalendarDays, ListTodo } from 'lucide-react';
import CalendarView from '../components/calendar/CalendarView';
import TodayTasksPanel from '../components/calendar/TodayTasksPanel';
import CalendarList from '../components/calendar/CalendarList';
import GoogleCalendarSection from '../components/calendar/GoogleCalendarSection';
import { useGoogleCalendarActions, useGoogleCalendarStatus, useGoogleEvents } from '../hooks/useGoogleCalendar';
import { showUndo } from '../lib/undo';
import EventDialog, { type EventDraft } from '../components/calendar/EventDialog';
import RecurringScopeDialog from '../components/calendar/RecurringScopeDialog';
import { TASK_PARAM } from '../components/tasks/TaskRow';
import { useCalendarActions, useCalendarRange, type EventInput } from '../hooks/useCalendar';
import { useUpdateTask } from '../hooks/useSmartLists';
import { DESKTOP_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import {
  CALENDAR_VIEWS,
  DEFAULT_BLOCK_MS,
  GOOGLE_CALENDAR,
  toGoogleItems,
  shortcutFor,
  toCalendarItems,
  type CalendarEventDto,
  type EventScope,
  newEventSlot,
} from '../lib/calendarEvents';

/** Cambio pendiente sobre un evento que se repite, a la espera de elegir a qué repeticiones afecta. */
type PendingScope =
  | { action: 'edit'; event: CalendarEventDto; patch: Partial<EventInput>; recurrenceChanged: boolean; revert?: () => void }
  | { action: 'delete'; event: CalendarEventDto };

const HIDDEN_KEY = 'dotask.calendar.hidden';

const readHidden = () => {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]'));
  } catch {
    return new Set<string>();
  }
};

/** Calendario: vista «Hoy» con las tareas de hoy a la izquierda y la línea de tiempo a la derecha. */
export default function CalendarPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const calendarRef = useRef<FullCalendar>(null);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [hidden, setHidden] = useState(readHidden);
  const [editing, setEditing] = useState<CalendarEventDto | null>(null);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [mobileTab, setMobileTab] = useState<'calendar' | 'tasks'>('calendar');
  const [pending, setPending] = useState<PendingScope | null>(null);
  const [params, setParams] = useSearchParams();

  const q = useCalendarRange(workspaceId, range?.from ?? null, range?.to ?? null);
  const actions = useCalendarActions(workspaceId);
  const updateTask = useUpdateTask(workspaceId);
  const data = q.data;

  const google = useGoogleCalendarStatus();
  const googleOn = !!google.data?.connected && !hidden.has(GOOGLE_CALENDAR);
  const googleQ = useGoogleEvents(range?.from ?? null, range?.to ?? null, googleOn);
  const googleActions = useGoogleCalendarActions(workspaceId);

  const items = useMemo(() => {
    const own = data ? toCalendarItems(data, hidden) : [];
    if (!googleOn || !googleQ.data) return own;
    const copied = new Set((data?.events ?? []).flatMap((e) => (e.externalId ? [e.externalId] : [])));
    return [...own, ...toGoogleItems(googleQ.data.events, copied)];
  }, [data, hidden, googleOn, googleQ.data]);
  const scheduled = useMemo(() => new Set((data?.events ?? []).flatMap((e) => (e.taskId ? [e.taskId] : []))), [data]);
  const dialogOpen = !!editing || !!draft || !!pending;

  const toggleHidden = (id: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
      return next;
    });

  const openTask = useCallback(
    (taskId: string) =>
      setParams((p) => {
        const next = new URLSearchParams(p);
        next.set(TASK_PARAM, taskId);
        return next;
      }),
    [setParams],
  );

  // Vuelta de Google tras conectar (?google=conectado|cancelado|error|no-disponible).
  const googleResult = params.get('google');
  const googleShown = useRef<string | null>(null);
  useEffect(() => {
    if (!googleResult || googleShown.current === googleResult) return;
    googleShown.current = googleResult;
    const messages: Record<string, string> = {
      conectado: 'Google Calendar quedó conectado.',
      cancelado: 'No se conectó Google Calendar.',
      'no-disponible': 'Google Calendar no está disponible en este servidor.',
    };
    showUndo(messages[googleResult] ?? 'No se pudo conectar Google Calendar. Inténtalo de nuevo.');
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete('google');
        return next;
      },
      { replace: true },
    );
  }, [googleResult, setParams]);

  // Atajos de teclado de Google Calendar (fuera de campos de texto y ventanas).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialogOpen || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
      const shortcut = shortcutFor(e.key);
      const api = calendarRef.current?.getApi();
      if (!shortcut || !api) return;
      e.preventDefault();
      if (shortcut.type === 'create') setDraft(newEventSlot(api.getDate()));
      if (shortcut.type === 'today') api.today();
      if (shortcut.type === 'prev') api.prev();
      if (shortcut.type === 'next') api.next();
      if (shortcut.type === 'view') api.changeView(shortcut.view);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialogOpen]);

  if (!workspaceId) return null;

  const onSelect = (arg: DateSelectArg) => {
    arg.view.calendar.unselect();
    setDraft({ start: arg.start, end: arg.end, allDay: arg.allDay });
  };

  const onEventClick = (arg: EventClickArg) => {
    const { kind, taskId, htmlLink } = arg.event.extendedProps;
    if (kind === 'due-task' && taskId) return openTask(taskId);
    if (kind === 'google') {
      if (htmlLink) window.open(htmlLink, '_blank', 'noopener,noreferrer');
      return;
    }
    const event = findEvent(arg.event.extendedProps);
    if (event) setEditing(event);
  };

  const findEvent = ({ eventId, occurrenceStart }: { eventId?: string; occurrenceStart?: string | null }) =>
    data?.events.find((e) => e.id === eventId && e.occurrenceStart === (occurrenceStart ?? null));

  const close = () => {
    setEditing(null);
    setDraft(null);
    setPending(null);
  };

  /** Guarda un cambio; si el evento se repite, primero pregunta a qué repeticiones afecta. */
  const saveEvent = (event: CalendarEventDto, patch: Partial<EventInput>, recurrenceChanged: boolean, revert?: () => void) => {
    if (event.recurring) return setPending({ action: 'edit', event, patch, recurrenceChanged, revert });
    actions.update.mutate({ id: event.id, patch }, { onSuccess: close, onError: () => revert?.() });
  };

  const deleteEvent = (event: CalendarEventDto) => {
    if (event.recurring) return setPending({ action: 'delete', event });
    actions.remove.mutate({ id: event.id }, { onSuccess: close });
  };

  const confirmScope = (scope: EventScope) => {
    if (!pending) return;
    const target = { scope, occurrenceStart: pending.event.occurrenceStart };
    if (pending.action === 'delete') {
      actions.remove.mutate({ id: pending.event.id, target }, { onSuccess: close });
      return;
    }
    const { revert } = pending;
    actions.update.mutate({ id: pending.event.id, patch: pending.patch, target }, { onSuccess: close, onError: () => revert?.() });
  };

  const cancelScope = () => {
    if (pending?.action === 'edit') pending.revert?.();
    setPending(null);
  };

  const onEventChange = (arg: EventDropArg | EventResizeDoneArg) => {
    const event = findEvent(arg.event.extendedProps);
    if (!event) return arg.revert();
    const start = arg.event.start!;
    const end = arg.event.end ?? new Date(start.getTime() + DEFAULT_BLOCK_MS);
    saveEvent(event, { startAt: start.toISOString(), endAt: end.toISOString(), allDay: arg.event.allDay }, false, () => arg.revert());
  };

  // Tarea soltada desde «Tareas de hoy»: se crea un bloque de 1 h (luego se estira).
  const onTaskDrop = (arg: EventReceiveArg) => {
    const taskId = arg.event.extendedProps.taskId as string;
    const start = arg.event.start!;
    const end = arg.event.allDay ? new Date(start.getTime() + 9 * 3600_000 + DEFAULT_BLOCK_MS) : arg.event.end ?? new Date(start.getTime() + DEFAULT_BLOCK_MS);
    const startAt = arg.event.allDay ? new Date(start.getTime() + 9 * 3600_000) : start;
    arg.event.remove();
    actions.schedule.mutate({ taskId, startAt: startAt.toISOString(), endAt: end.toISOString() });
  };

  const onToggleTask = (taskId: string, completed: boolean) =>
    updateTask.mutate({ taskId, patch: { status: completed ? 'not_started' : 'completed' } });

  const side = (
    <div className="flex min-h-0 flex-col gap-6">
      <TodayTasksPanel workspaceId={workspaceId} scheduledTaskIds={scheduled} />
      {data && <CalendarList calendars={data.calendars} hidden={hidden} onToggle={toggleHidden} />}
      {google.data && (
        <GoogleCalendarSection
          status={google.data}
          visible={!hidden.has(GOOGLE_CALENDAR)}
          onToggle={() => toggleHidden(GOOGLE_CALENDAR)}
          needsReconnect={googleQ.data?.error === 'reconnect'}
          onDisconnect={() => googleActions.disconnect.mutate()}
          disconnecting={googleActions.disconnect.isPending}
        />
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {!desktop && (
        <div className="flex border-b border-gray-200 bg-white" role="tablist">
          {(
            [
              ['calendar', 'Calendario', CalendarDays],
              ['tasks', 'Tareas de hoy', ListTodo],
            ] as const
          ).map(([tab, label, Icon]) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={mobileTab === tab}
              onClick={() => setMobileTab(tab)}
              className={`flex flex-1 items-center justify-center gap-2 py-2.5 text-sm ${
                mobileTab === tab ? 'border-b-2 border-blue-600 font-semibold text-blue-800' : 'text-gray-600'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        {desktop && <aside className="flex w-72 shrink-0 flex-col overflow-y-auto border-r border-gray-200 bg-gray-50 p-3">{side}</aside>}
        {!desktop && mobileTab === 'tasks' && <div className="min-h-0 flex-1 overflow-y-auto bg-gray-50 p-3">{side}</div>}
        <div className={`dt-calendar min-h-0 flex-1 bg-white p-2 md:p-3 ${!desktop && mobileTab === 'tasks' ? 'hidden' : ''}`}>
          <CalendarView
            ref={calendarRef}
            items={items}
            initialView={desktop ? CALENDAR_VIEWS.day : CALENDAR_VIEWS.day}
            onRangeChange={(from, to) => setRange({ from, to })}
            onSelect={onSelect}
            onEventClick={onEventClick}
            onEventChange={onEventChange}
            onTaskDrop={onTaskDrop}
            onToggleTask={onToggleTask}
            onCreate={() => setDraft(newEventSlot(calendarRef.current?.getApi().getDate() ?? new Date()))}
          />
        </div>
      </div>
      {(editing || draft) && data && (
        <EventDialog
          key={editing ? `${editing.id}@${editing.occurrenceStart}` : 'new'}
          calendars={data.calendars}
          event={editing ?? undefined}
          draft={draft ?? undefined}
          busy={actions.create.isPending || actions.update.isPending || actions.remove.isPending}
          onSave={(input, recurrenceChanged) => {
            if (editing) saveEvent(editing, input, recurrenceChanged);
            else actions.create.mutate(input, { onSuccess: close });
          }}
          onDelete={editing ? () => deleteEvent(editing) : undefined}
          onOpenTask={(taskId) => {
            close();
            openTask(taskId);
          }}
          onCopyToGoogle={
            editing && google.data?.connected
              ? () =>
                  googleActions.copy.mutate(editing.id, {
                    onSuccess: (r) => {
                      close();
                      showUndo(r.updated ? `«${editing.title}» se actualizó en Google Calendar` : `«${editing.title}» se copió a Google Calendar`);
                    },
                    onError: (err) => showUndo(err instanceof Error ? err.message : 'No se pudo copiar a Google.'),
                  })
              : undefined
          }
          copyingToGoogle={googleActions.copy.isPending}
          onClose={close}
        />
      )}
      {pending && (
        <RecurringScopeDialog
          action={pending.action}
          recurrenceChanged={pending.action === 'edit' && pending.recurrenceChanged}
          busy={actions.update.isPending || actions.remove.isPending}
          onConfirm={confirmScope}
          onCancel={cancelScope}
        />
      )}
    </div>
  );
}
