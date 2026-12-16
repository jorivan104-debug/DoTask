import { describe, expect, it } from 'vitest';
import {
  blockUsage,
  DUE_TASKS_CALENDAR,
  formatMinutes,
  occurrenceKey,
  scopeOptionsFor,
  toCalendarItems,
  type CalendarRangeDto,
} from '../calendarEvents';
import { toGoogleItems } from '../calendarEvents';

const data: CalendarRangeDto = {
  calendars: [
    { id: 'me', name: 'Mi calendario', color: 'blue', ownerUserId: 'u1', personal: true },
    { id: 'ws', name: 'Equipo', color: 'green', ownerUserId: null, personal: false },
  ],
  events: [
    {
      id: 'e1', calendarId: 'ws', title: 'Reunión', description: null, location: null,
      startAt: '2026-12-14T14:00:00Z', endAt: '2026-12-14T15:00:00Z', originalEndAt: null,
      allDay: false, color: null, busy: true, reminders: [], taskId: null, source: 'user', task: null,
      timezone: null, recurrence: null, occurrenceStart: null, recurring: false,
    },
    {
      id: 'b1', calendarId: 'me', title: 'Revisar propuesta', description: null, location: null,
      startAt: '2026-12-14T15:00:00Z', endAt: '2026-12-14T16:00:00Z', originalEndAt: null,
      allDay: false, color: null, busy: true, reminders: [], taskId: 't1', source: 'user',
      timezone: null, recurrence: null, occurrenceStart: null, recurring: false,
      task: { id: 't1', title: 'Revisar propuesta', status: 'completed', completedAt: '2026-12-14T15:40:00Z', list: { id: 'l1', name: 'Trabajo' } },
    },
  ],
  tasks: [{ id: 't2', title: 'Pagar dominio', status: 'not_started', dueAt: '2026-12-15T04:59:00Z', importance: 'normal', list: { id: 'l1', name: 'Trabajo' } }],
};

describe('toCalendarItems', () => {
  it('distingue eventos, bloques de tarea y tareas con vencimiento', () => {
    const items = toCalendarItems(data);
    expect(items.map((i) => i.extendedProps.kind)).toEqual(['event', 'block', 'due-task']);
  });

  it('un evento usa el color de su calendario', () => {
    const [event] = toCalendarItems(data);
    expect(event.backgroundColor).toBe('#dcfce7');
  });

  it('un bloque de tarea completada se marca como hecho', () => {
    const block = toCalendarItems(data)[1];
    expect(block.classNames).toEqual(['dt-block', 'dt-done']);
    expect(block.extendedProps).toMatchObject({ taskId: 't1', completed: true });
  });

  it('las tareas con vencimiento van en «Todo el día» y no se arrastran', () => {
    const due = toCalendarItems(data)[2];
    expect(due).toMatchObject({ id: 'task-t2', allDay: true, editable: false });
  });

  it('oculta los calendarios desmarcados y las tareas con vencimiento si se piden ocultas', () => {
    const items = toCalendarItems(data, new Set(['ws', DUE_TASKS_CALENDAR]));
    expect(items.map((i) => i.id)).toEqual(['b1']);
  });
});

describe('blockUsage', () => {
  it('compara lo planeado con lo usado en un bloque recortado', () => {
    const usage = blockUsage({ startAt: '2026-12-14T14:00:00Z', endAt: '2026-12-14T15:20:00Z', originalEndAt: '2026-12-14T16:00:00Z' });
    expect(usage).toEqual({ planned: 120, used: 80 });
    expect(`planeado ${formatMinutes(usage.planned)} · usado ${formatMinutes(usage.used)}`).toBe('planeado 2 h · usado 1 h 20 min');
  });
});

describe('shortcutFor', () => {
  it('usa los atajos de Google Calendar', async () => {
    const { shortcutFor } = await import('../calendarEvents');
    expect(shortcutFor('t')).toEqual({ type: 'today' });
    expect(shortcutFor('W')).toEqual({ type: 'view', view: 'timeGridWeek' });
    expect(shortcutFor('x')).toEqual({ type: 'view', view: 'timeGridFourDay' });
    expect(shortcutFor('j')).toEqual({ type: 'next' });
    expect(shortcutFor('k')).toEqual({ type: 'prev' });
    expect(shortcutFor('c')).toEqual({ type: 'create' });
    expect(shortcutFor('z')).toBeNull();
  });
});

describe('newEventSlot', () => {
  it('hoy: la próxima hora en punto; otro día: las 9:00', async () => {
    const { newEventSlot } = await import('../calendarEvents');
    const now = new Date(2026, 11, 14, 10, 20);
    expect(newEventSlot(new Date(2026, 11, 14), now)).toEqual({
      start: new Date(2026, 11, 14, 11),
      end: new Date(2026, 11, 14, 12),
      allDay: false,
    });
    expect(newEventSlot(new Date(2026, 11, 18), now).start).toEqual(new Date(2026, 11, 18, 9));
  });
});

describe('eventos que se repiten', () => {
  it('cada repetición tiene su propio id en la vista', () => {
    const base = data.events[0]!;
    const a = { ...base, recurring: true, occurrenceStart: '2026-12-14T14:00:00Z' };
    const b = { ...base, recurring: true, occurrenceStart: '2026-12-15T14:00:00Z', startAt: '2026-12-15T14:00:00Z' };
    const items = toCalendarItems({ ...data, events: [a, b], tasks: [] });
    expect(items.map((i) => i.id)).toEqual(['e1@2026-12-14T14:00:00Z', 'e1@2026-12-15T14:00:00Z']);
    expect(items[1]!.extendedProps).toMatchObject({ eventId: 'e1', occurrenceStart: '2026-12-15T14:00:00Z', recurring: true });
    expect(occurrenceKey(base)).toBe('e1');
  });

  it('si cambia la regla no se ofrece «Este evento»', () => {
    expect(scopeOptionsFor(false).map((o) => o.value)).toEqual(['this', 'following', 'all']);
    expect(scopeOptionsFor(true).map((o) => o.value)).toEqual(['following', 'all']);
  });
});

describe('toGoogleItems', () => {
  const g = { id: 'g1', title: 'Dentista', location: null, startAt: '2026-12-14T10:00:00-05:00', endAt: '2026-12-14T11:00:00-05:00', allDay: false, busy: true, htmlLink: 'https://g/1' };
  it('eventos de Google en solo lectura, con su enlace', () => {
    const [item] = toGoogleItems([g]);
    expect(item).toMatchObject({ id: 'google-g1', editable: false, extendedProps: { kind: 'google', htmlLink: 'https://g/1' } });
  });
  it('omite las copias de eventos de DoTask', () => {
    expect(toGoogleItems([g], new Set(['g1']))).toEqual([]);
  });
});
