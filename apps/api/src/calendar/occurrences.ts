import type { Recurrence } from '@dotask/shared';
import { fromLocal, localParts, nextLocal, toLocalDay } from '../tasks/recurrence';

/** Lo que hace falta de un evento para calcular sus repeticiones. */
export interface RecurringEvent {
  startAt: Date;
  endAt: Date;
  recurrence: Recurrence | null;
  timezone?: string | null;
  exceptions?: OccurrenceException[];
}

export interface OccurrenceException {
  originalStart: Date;
  cancelled: boolean;
  startAt: Date | null;
  endAt: Date | null;
  title: string | null;
}

export interface Occurrence {
  /** Inicio que le toca por la regla: identifica la repetición aunque se haya movido. */
  originalStart: Date;
  startAt: Date;
  endAt: Date;
  title: string | null;
}

/** Tope de repeticiones que se recorren para un rango (una serie diaria de casi 14 años). */
const MAX_STEPS = 5000;
/** Margen para encontrar repeticiones movidas («solo este») hacia dentro del rango. */
const MOVED_MARGIN_MS = 31 * 86_400_000;

/**
 * Inicios de la serie en orden, según la regla y en la hora local de su zona horaria
 * (así «todos los lunes a las 9:00» sigue a las 9:00 tras el cambio de horario).
 * El primero es siempre el inicio del evento.
 */
export function* seriesStarts(event: Pick<RecurringEvent, 'startAt' | 'recurrence' | 'timezone'>): Generator<Date> {
  yield event.startAt;
  const recurrence = event.recurrence;
  if (!recurrence) return;
  const timeZone = event.timezone || 'UTC';
  const { range } = recurrence;
  const limit = range.type === 'numbered' ? (range.numberOfOccurrences ?? 1) : Infinity;
  let parts = localParts(event.startAt, timeZone);
  for (let n = 1; n < limit && n < MAX_STEPS; n++) {
    parts = nextLocal(parts, recurrence);
    if (range.type === 'endDate' && range.endDate && toLocalDay(parts) > range.endDate) return;
    yield fromLocal(parts, timeZone);
  }
}

/**
 * Repeticiones de un evento que se cruzan con [from, to), con las excepciones aplicadas:
 * las canceladas no salen y las movidas salen con su nueva hora y título.
 */
export function expandOccurrences(event: RecurringEvent, from: Date, to: Date): Occurrence[] {
  const duration = event.endAt.getTime() - event.startAt.getTime();
  const exceptions = new Map((event.exceptions ?? []).map((e) => [e.originalStart.getTime(), e]));
  const windowStart = from.getTime() - duration - MOVED_MARGIN_MS;
  const windowEnd = to.getTime() + MOVED_MARGIN_MS;
  const result: Occurrence[] = [];
  for (const start of seriesStarts(event)) {
    const t = start.getTime();
    if (t >= windowEnd) break;
    if (t < windowStart) continue;
    const exception = exceptions.get(t);
    if (exception?.cancelled) continue;
    const startAt = exception?.startAt ?? start;
    const endAt = exception?.endAt ?? new Date(startAt.getTime() + duration);
    if (startAt < to && endAt > from) {
      result.push({ originalStart: start, startAt, endAt, title: exception?.title ?? null });
    }
  }
  return result;
}

/** Cuántas repeticiones hay antes de `occurrenceStart` (para partir una serie numerada). */
export function countBefore(event: Pick<RecurringEvent, 'startAt' | 'recurrence' | 'timezone'>, occurrenceStart: Date) {
  let count = 0;
  for (const start of seriesStarts(event)) {
    if (start >= occurrenceStart) break;
    count++;
  }
  return count;
}

/** ¿Es `occurrenceStart` una repetición real de la serie? */
export function isOccurrence(event: Pick<RecurringEvent, 'startAt' | 'recurrence' | 'timezone'>, occurrenceStart: Date) {
  for (const start of seriesStarts(event)) {
    if (start.getTime() === occurrenceStart.getTime()) return true;
    if (start > occurrenceStart) return false;
  }
  return false;
}

/** Día local (AAAA-MM-DD) anterior al de un instante, en la zona del evento (para cortar la serie). */
export function dayBefore(instant: Date, timeZone: string | null | undefined): string {
  const p = localParts(instant, timeZone || 'UTC');
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day - 1));
  return d.toISOString().slice(0, 10);
}
