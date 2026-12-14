import { countBefore, dayBefore, expandOccurrences, isOccurrence } from './occurrences';

const d = (iso: string) => new Date(iso);
const weeklyMonday = {
  startAt: d('2026-12-07T14:00:00Z'), // lunes 9:00 en Bogotá
  endAt: d('2026-12-07T15:00:00Z'),
  timezone: 'America/Bogota',
  recurrence: { pattern: { type: 'weekly' as const, interval: 1, daysOfWeek: ['monday' as const] }, range: { type: 'noEnd' as const } },
};

describe('expandOccurrences', () => {
  it('devuelve solo el evento si no se repite', () => {
    const ev = { ...weeklyMonday, recurrence: null };
    expect(expandOccurrences(ev, d('2026-12-01T00:00:00Z'), d('2026-12-31T00:00:00Z'))).toHaveLength(1);
    expect(expandOccurrences(ev, d('2026-12-08T00:00:00Z'), d('2026-12-31T00:00:00Z'))).toHaveLength(0);
  });

  it('expande una serie semanal dentro del rango', () => {
    const occ = expandOccurrences(weeklyMonday, d('2026-12-10T00:00:00Z'), d('2027-01-01T00:00:00Z'));
    expect(occ.map((o) => o.startAt.toISOString())).toEqual([
      '2026-12-14T14:00:00.000Z',
      '2026-12-21T14:00:00.000Z',
      '2026-12-28T14:00:00.000Z',
    ]);
    expect(occ[0]!.endAt.toISOString()).toBe('2026-12-14T15:00:00.000Z');
  });

  it('mantiene la hora local con cambio de horario', () => {
    const ev = {
      startAt: d('2027-03-01T14:00:00Z'), // 9:00 en Nueva York (EST)
      endAt: d('2027-03-01T15:00:00Z'),
      timezone: 'America/New_York',
      recurrence: { pattern: { type: 'daily' as const, interval: 7 }, range: { type: 'noEnd' as const } },
    };
    const occ = expandOccurrences(ev, d('2027-03-20T00:00:00Z'), d('2027-03-30T00:00:00Z'));
    expect(occ[0]!.startAt.toISOString()).toBe('2027-03-22T13:00:00.000Z'); // 9:00 EDT
  });

  it('respeta el número de repeticiones y la fecha final', () => {
    const numbered = { ...weeklyMonday, recurrence: { ...weeklyMonday.recurrence, range: { type: 'numbered' as const, numberOfOccurrences: 2 } } };
    expect(expandOccurrences(numbered, d('2026-12-01T00:00:00Z'), d('2027-02-01T00:00:00Z'))).toHaveLength(2);
    const until = { ...weeklyMonday, recurrence: { ...weeklyMonday.recurrence, range: { type: 'endDate' as const, endDate: '2026-12-21' } } };
    expect(expandOccurrences(until, d('2026-12-01T00:00:00Z'), d('2027-02-01T00:00:00Z'))).toHaveLength(3);
  });

  it('aplica excepciones: cancelada y movida', () => {
    const ev = {
      ...weeklyMonday,
      exceptions: [
        { originalStart: d('2026-12-14T14:00:00Z'), cancelled: true, startAt: null, endAt: null, title: null },
        { originalStart: d('2026-12-21T14:00:00Z'), cancelled: false, startAt: d('2026-12-22T16:00:00Z'), endAt: d('2026-12-22T18:00:00Z'), title: 'Movida' },
      ],
    };
    const occ = expandOccurrences(ev, d('2026-12-10T00:00:00Z'), d('2026-12-27T00:00:00Z'));
    expect(occ).toEqual([
      { originalStart: d('2026-12-21T14:00:00Z'), startAt: d('2026-12-22T16:00:00Z'), endAt: d('2026-12-22T18:00:00Z'), title: 'Movida' },
    ]);
  });

  it('incluye una repetición movida hacia dentro del rango', () => {
    const ev = {
      ...weeklyMonday,
      exceptions: [{ originalStart: d('2026-12-28T14:00:00Z'), cancelled: false, startAt: d('2026-12-23T14:00:00Z'), endAt: d('2026-12-23T15:00:00Z'), title: null }],
    };
    const occ = expandOccurrences(ev, d('2026-12-23T00:00:00Z'), d('2026-12-24T00:00:00Z'));
    expect(occ).toHaveLength(1);
    expect(occ[0]!.originalStart.toISOString()).toBe('2026-12-28T14:00:00.000Z');
  });
});

describe('ayudas para partir la serie', () => {
  it('cuenta las repeticiones anteriores y reconoce repeticiones reales', () => {
    expect(countBefore(weeklyMonday, d('2026-12-21T14:00:00Z'))).toBe(2);
    expect(isOccurrence(weeklyMonday, d('2026-12-21T14:00:00Z'))).toBe(true);
    expect(isOccurrence(weeklyMonday, d('2026-12-22T14:00:00Z'))).toBe(false);
  });

  it('calcula el día local anterior', () => {
    expect(dayBefore(d('2026-12-21T14:00:00Z'), 'America/Bogota')).toBe('2026-12-20');
    expect(dayBefore(d('2026-12-01T02:00:00Z'), 'America/Bogota')).toBe('2026-11-29');
  });
});
