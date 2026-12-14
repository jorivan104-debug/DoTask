import { freeSlots, localDayWindow, todayIn } from './free-time';

const d = (iso: string) => new Date(iso);

describe('freeSlots', () => {
  const from = d('2026-12-14T14:00:00Z');
  const to = d('2026-12-14T23:00:00Z');

  it('sin eventos, todo el horario está libre', () => {
    expect(freeSlots([], from, to, 30)).toEqual([{ start: from, end: to }]);
  });

  it('descuenta eventos solapados y desordenados, y descarta huecos cortos', () => {
    const busy = [
      { start: d('2026-12-14T16:00:00Z'), end: d('2026-12-14T17:00:00Z') },
      { start: d('2026-12-14T14:30:00Z'), end: d('2026-12-14T15:40:00Z') },
      { start: d('2026-12-14T16:30:00Z'), end: d('2026-12-14T18:00:00Z') },
    ];
    expect(freeSlots(busy, from, to, 30)).toEqual([
      { start: from, end: d('2026-12-14T14:30:00Z') },
      { start: d('2026-12-14T18:00:00Z'), end: to },
    ]);
  });

  it('un evento que cubre todo deja el día sin huecos', () => {
    expect(freeSlots([{ start: d('2026-12-14T10:00:00Z'), end: d('2026-12-15T00:00:00Z') }], from, to, 15)).toEqual([]);
  });
});

describe('localDayWindow', () => {
  it('calcula la jornada en la zona horaria', () => {
    expect(localDayWindow('2026-12-14', 'America/Bogota', 9, 18)).toEqual({
      start: d('2026-12-14T14:00:00Z'),
      end: d('2026-12-14T23:00:00Z'),
    });
    expect(localDayWindow('2026-12-14', 'America/Bogota').end).toEqual(d('2026-12-15T05:00:00Z'));
  });

  it('hoy depende de la zona horaria', () => {
    expect(todayIn('America/Bogota', d('2026-12-15T03:00:00Z'))).toBe('2026-12-14');
    expect(todayIn('Europe/Madrid', d('2026-12-15T03:00:00Z'))).toBe('2026-12-15');
  });
});
