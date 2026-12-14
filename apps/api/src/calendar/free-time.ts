import { fromLocal, localParts } from '../tasks/recurrence';

export interface Interval {
  start: Date;
  end: Date;
}

/**
 * Huecos libres de al menos `minMinutes` dentro de [from, to), descontando los
 * intervalos ocupados (pueden venir desordenados y solaparse).
 */
export function freeSlots(busy: Interval[], from: Date, to: Date, minMinutes: number): Interval[] {
  const sorted = busy
    .filter((b) => b.end > from && b.start < to)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const slots: Interval[] = [];
  let cursor = from.getTime();
  const push = (end: number) => {
    if (end - cursor >= minMinutes * 60_000) slots.push({ start: new Date(cursor), end: new Date(end) });
  };
  for (const b of sorted) {
    if (b.start.getTime() > cursor) push(b.start.getTime());
    cursor = Math.max(cursor, b.end.getTime());
    if (cursor >= to.getTime()) return slots;
  }
  push(to.getTime());
  return slots;
}

/** Inicio y fin de un día local (AAAA-MM-DD) en una zona horaria, opcionalmente entre dos horas. */
export function localDayWindow(day: string, timeZone: string, startHour = 0, endHour = 24): Interval {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const at = (hour: number) => {
    const extraDays = Math.floor(hour / 24);
    return fromLocal({ year, month, day: date + extraDays, hour: hour % 24, minute: 0, second: 0 }, timeZone);
  };
  return { start: at(startHour), end: at(endHour) };
}

/** Día local de hoy (AAAA-MM-DD) en la zona horaria. */
export function todayIn(timeZone: string, now = new Date()): string {
  const p = localParts(now, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}
