import type { Recurrence, Weekday } from '@dotask/shared';

/** Traducciones entre los eventos de DoTask y los de la API de Google Calendar (v3). */

export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';

const BYDAY: Record<Weekday, string> = {
  sunday: 'SU',
  monday: 'MO',
  tuesday: 'TU',
  wednesday: 'WE',
  thursday: 'TH',
  friday: 'FR',
  saturday: 'SA',
};

/** Repetición de DoTask → RRULE (RFC 5545), como la espera Google. */
export function toRRule(recurrence: Recurrence): string {
  const { pattern, range } = recurrence;
  const parts = [`FREQ=${pattern.type.toUpperCase()}`];
  if (pattern.interval > 1) parts.push(`INTERVAL=${pattern.interval}`);
  if (pattern.type === 'weekly' && pattern.daysOfWeek?.length) {
    parts.push(`BYDAY=${pattern.daysOfWeek.map((d) => BYDAY[d]).join(',')}`);
  }
  if (range.type === 'endDate' && range.endDate) parts.push(`UNTIL=${range.endDate.replaceAll('-', '')}T235959Z`);
  if (range.type === 'numbered' && range.numberOfOccurrences) parts.push(`COUNT=${range.numberOfOccurrences}`);
  return `RRULE:${parts.join(';')}`;
}

const localDay = (d: Date, timezone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export interface CopyableEvent {
  title: string;
  description: string | null;
  location: string | null;
  startAt: Date;
  endAt: Date;
  allDay: boolean;
  timezone: string | null;
  recurrence: unknown;
  busy: boolean;
  reminders: number[];
}

/** Cuerpo de `events.insert` / `events.patch` para copiar un evento de DoTask a Google. */
export function toGoogleEvent(event: CopyableEvent, fallbackTimezone: string, link?: string) {
  const timeZone = event.timezone || fallbackTimezone;
  const startDay = localDay(event.startAt, timeZone);
  // En Google, el fin de un evento de todo el día es exclusivo (el día siguiente).
  const endDay = event.endAt > event.startAt ? localDay(new Date(event.endAt.getTime() - 1), timeZone) : startDay;
  const description = [event.description, link ? `Creado en DoTask: ${link}` : null].filter(Boolean).join('\n\n');
  return {
    summary: event.title,
    description: description || undefined,
    location: event.location ?? undefined,
    start: event.allDay ? { date: startDay } : { dateTime: event.startAt.toISOString(), timeZone },
    end: event.allDay ? { date: addDays(endDay, 1) } : { dateTime: event.endAt.toISOString(), timeZone },
    recurrence: event.recurrence ? [toRRule(event.recurrence as Recurrence)] : undefined,
    transparency: event.busy ? 'opaque' : 'transparent',
    reminders: event.reminders.length
      ? { useDefault: false, overrides: event.reminders.slice(0, 5).map((minutes) => ({ method: 'popup', minutes })) }
      : { useDefault: true },
  };
}

/** Lo que interesa de un evento de Google (`events.list`, con `singleEvents=true`). */
export interface GoogleEventItem {
  id?: string;
  status?: string;
  summary?: string;
  location?: string;
  htmlLink?: string;
  transparency?: string;
  start?: { date?: string; dateTime?: string; timeZone?: string };
  end?: { date?: string; dateTime?: string; timeZone?: string };
}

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

/** Evento de Google → lo que pinta el calendario (solo lectura). Los cancelados se omiten. */
export function fromGoogleEvent(item: GoogleEventItem): GoogleEventDto | null {
  if (!item.id || item.status === 'cancelled' || !item.start || !item.end) return null;
  const allDay = !!item.start.date;
  const startAt = item.start.dateTime ?? item.start.date;
  const endAt = item.end.dateTime ?? item.end.date;
  if (!startAt || !endAt) return null;
  return {
    id: item.id,
    title: item.summary?.trim() || '(Sin título)',
    location: item.location ?? null,
    startAt,
    endAt,
    allDay,
    busy: item.transparency !== 'transparent',
    htmlLink: item.htmlLink ?? null,
  };
}
