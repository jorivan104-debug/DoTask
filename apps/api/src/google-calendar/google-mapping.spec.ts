import { fromGoogleEvent, toGoogleEvent, toRRule } from './google-mapping';

describe('toRRule', () => {
  it('traduce patrón, intervalo, días y fin', () => {
    expect(toRRule({ pattern: { type: 'daily', interval: 1 }, range: { type: 'noEnd' } })).toBe('RRULE:FREQ=DAILY');
    expect(
      toRRule({ pattern: { type: 'weekly', interval: 2, daysOfWeek: ['monday', 'thursday'] }, range: { type: 'numbered', numberOfOccurrences: 6 } }),
    ).toBe('RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH;COUNT=6');
    expect(toRRule({ pattern: { type: 'monthly', interval: 1 }, range: { type: 'endDate', endDate: '2027-03-31' } })).toBe(
      'RRULE:FREQ=MONTHLY;UNTIL=20270331T235959Z',
    );
  });
});

const base = {
  title: 'Reunión',
  description: null,
  location: null,
  startAt: new Date('2026-12-14T15:00:00Z'),
  endAt: new Date('2026-12-14T16:00:00Z'),
  allDay: false,
  timezone: null,
  recurrence: null,
  busy: true,
  reminders: [],
};

describe('toGoogleEvent', () => {
  it('evento con hora: dateTime y zona horaria', () => {
    const g = toGoogleEvent(base, 'America/Bogota');
    expect(g.start).toEqual({ dateTime: '2026-12-14T15:00:00.000Z', timeZone: 'America/Bogota' });
    expect(g.end).toEqual({ dateTime: '2026-12-14T16:00:00.000Z', timeZone: 'America/Bogota' });
    expect(g.transparency).toBe('opaque');
    expect(g.reminders).toEqual({ useDefault: true });
    expect(g.recurrence).toBeUndefined();
  });

  it('todo el día: fechas locales con fin exclusivo', () => {
    const g = toGoogleEvent(
      { ...base, allDay: true, startAt: new Date('2026-12-14T05:00:00Z'), endAt: new Date('2026-12-16T05:00:00Z') },
      'America/Bogota',
    );
    expect(g.start).toEqual({ date: '2026-12-14' });
    expect(g.end).toEqual({ date: '2026-12-16' });
  });

  it('avisos, disponible, repetición y enlace a DoTask', () => {
    const g = toGoogleEvent(
      { ...base, busy: false, reminders: [10, 0], description: 'Notas', recurrence: { pattern: { type: 'daily', interval: 1 }, range: { type: 'noEnd' } } },
      'UTC',
      'https://app/x',
    );
    expect(g.transparency).toBe('transparent');
    expect(g.reminders).toEqual({ useDefault: false, overrides: [{ method: 'popup', minutes: 10 }, { method: 'popup', minutes: 0 }] });
    expect(g.recurrence).toEqual(['RRULE:FREQ=DAILY']);
    expect(g.description).toBe('Notas\n\nCreado en DoTask: https://app/x');
  });
});

describe('fromGoogleEvent', () => {
  it('evento con hora y de todo el día', () => {
    expect(
      fromGoogleEvent({ id: 'a', summary: 'Dentista', start: { dateTime: '2026-12-14T10:00:00-05:00' }, end: { dateTime: '2026-12-14T11:00:00-05:00' }, htmlLink: 'https://g/a' }),
    ).toEqual({ id: 'a', title: 'Dentista', location: null, startAt: '2026-12-14T10:00:00-05:00', endAt: '2026-12-14T11:00:00-05:00', allDay: false, busy: true, htmlLink: 'https://g/a' });
    expect(fromGoogleEvent({ id: 'b', start: { date: '2026-12-24' }, end: { date: '2026-12-25' }, transparency: 'transparent' })).toMatchObject({
      title: '(Sin título)',
      allDay: true,
      busy: false,
    });
  });

  it('omite cancelados o incompletos', () => {
    expect(fromGoogleEvent({ id: 'c', status: 'cancelled', start: { date: '2026-12-24' }, end: { date: '2026-12-25' } })).toBeNull();
    expect(fromGoogleEvent({ id: 'd' })).toBeNull();
  });
});
