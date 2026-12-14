import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  createCalendarEventSchema,
  scheduleTaskSchema,
  updateCalendarEventSchema,
  type EventScope,
  type Recurrence,
} from '@dotask/shared';
import type { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { CalendarService, DEFAULT_BLOCK_MINUTES } from '../calendar/calendar.service';
import { freeSlots, localDayWindow, todayIn } from '../calendar/free-time';
import { memberOf } from './mcp-tasks.service';

function parse<S extends z.ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const detail = result.error.issues.map((i) => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; ');
    throw new BadRequestException(`Datos no válidos: ${detail}`);
  }
  return result.data;
}

const MAX_FREE_DAYS = 14;

export interface EventArgs {
  calendarId?: string;
  title?: string;
  description?: string | null;
  location?: string | null;
  startAt?: string;
  endAt?: string;
  allDay?: boolean;
  reminders?: number[];
  recurrence?: Recurrence | null;
  busy?: boolean;
  timezone?: string;
}

type RangeResult = Awaited<ReturnType<CalendarService['range']>>;

/**
 * Calendario para Claude: agenda del día, eventos, bloques de tiempo para tareas y
 * huecos libres. Usa el mismo servicio que la app, con `source = claude`.
 */
@Injectable()
export class McpCalendarService {
  constructor(
    private prisma: PrismaService,
    private workspaces: WorkspacesService,
    private calendar: CalendarService,
  ) {}

  /** Zona horaria del usuario (la de su perfil; UTC si no tiene). */
  async timezoneOf(userId: string, override?: string) {
    if (override) return override;
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
    return user?.timezone || 'UTC';
  }

  async listEvents(userId: string, workspaceId: string, from: string, to: string) {
    await this.workspaces.assertMembership(workspaceId, userId);
    const data = await this.calendar.range(workspaceId, userId, { from, to });
    return this.present(data);
  }

  /** Agenda de un día: eventos y bloques en orden, y las tareas que vencen ese día. */
  async dayAgenda(userId: string, workspaceId: string, day?: string, timezone?: string) {
    const timeZone = await this.timezoneOf(userId, timezone);
    const date = day ?? todayIn(timeZone);
    const { start, end } = localDayWindow(date, timeZone);
    await this.workspaces.assertMembership(workspaceId, userId);
    const data = await this.calendar.range(workspaceId, userId, { from: start.toISOString(), to: end.toISOString() });
    return { date, timezone: timeZone, ...this.present(data) };
  }

  async createEvent(userId: string, workspaceId: string, args: EventArgs) {
    await this.workspaces.assertMembership(workspaceId, userId);
    const calendarId = args.calendarId ?? (await this.personalCalendar(workspaceId, userId));
    const timezone = await this.timezoneOf(userId, args.timezone);
    const data = parse(createCalendarEventSchema, { ...args, calendarId, timezone });
    return this.presentEvent(await this.calendar.createEvent(workspaceId, userId, data, 'claude'));
  }

  async updateEvent(
    userId: string,
    eventId: string,
    args: EventArgs & { scope?: EventScope; occurrenceStart?: string },
  ) {
    const workspaceId = await this.workspaceOfEvent(userId, eventId);
    const data = parse(updateCalendarEventSchema, args);
    return this.presentEvent(await this.calendar.updateEvent(workspaceId, userId, eventId, data, 'claude'));
  }

  /** Reserva tiempo para una tarea (un bloque ligado a ella). Sin fin: 1 hora. */
  async scheduleTask(userId: string, taskId: string, startAt: string, endAt?: string, calendarId?: string) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, list: { project: { workspace: memberOf(userId) } } },
      select: { list: { select: { project: { select: { workspaceId: true } } } } },
    });
    if (!task) throw new NotFoundException('Tarea no encontrada o sin acceso');
    const end = endAt ?? new Date(new Date(startAt).getTime() + DEFAULT_BLOCK_MINUTES * 60_000).toISOString();
    const data = parse(scheduleTaskSchema, { startAt, endAt: end, ...(calendarId ? { calendarId } : {}) });
    const event = await this.calendar.scheduleTask(task.list.project.workspaceId, userId, taskId, data, 'claude');
    return this.presentEvent(event);
  }

  /**
   * Huecos libres de al menos `minutes` entre `fromDay` y `toDay` (días locales, incluidos),
   * dentro del horario `startHour`–`endHour`. Cuentan como ocupados los eventos y bloques
   * marcados como ocupados de los calendarios visibles del usuario.
   */
  async findFreeTime(
    userId: string,
    workspaceId: string,
    opts: { minutes: number; fromDay?: string; toDay?: string; startHour?: number; endHour?: number; timezone?: string },
  ) {
    const timeZone = await this.timezoneOf(userId, opts.timezone);
    const fromDay = opts.fromDay ?? todayIn(timeZone);
    const toDay = opts.toDay ?? fromDay;
    const startHour = opts.startHour ?? 9;
    const endHour = opts.endHour ?? 18;
    if (endHour <= startHour) throw new BadRequestException('La hora final debe ser posterior a la inicial');
    const days = this.daysBetween(fromDay, toDay);
    if (days.length > MAX_FREE_DAYS) throw new BadRequestException(`Como máximo ${MAX_FREE_DAYS} días`);

    await this.workspaces.assertMembership(workspaceId, userId);
    const first = localDayWindow(days[0]!, timeZone);
    const last = localDayWindow(days[days.length - 1]!, timeZone);
    const data = await this.calendar.range(workspaceId, userId, { from: first.start.toISOString(), to: last.end.toISOString() });
    const busy = data.events
      .filter((e) => e.busy && !e.allDay)
      .map((e) => ({ start: new Date(e.startAt), end: new Date(e.endAt) }));
    const now = new Date();
    const slots = days.flatMap((day) => {
      const window = localDayWindow(day, timeZone, startHour, endHour);
      if (window.end <= now) return [];
      const from = window.start < now ? this.roundUp(now) : window.start;
      return freeSlots(busy, from, window.end, opts.minutes).map((s) => ({
        day,
        start: s.start.toISOString(),
        end: s.end.toISOString(),
        minutes: Math.round((s.end.getTime() - s.start.getTime()) / 60_000),
      }));
    });
    return { timezone: timeZone, working_hours: `${startHour}:00–${endHour}:00`, slots };
  }

  private present(data: RangeResult) {
    return {
      calendars: data.calendars.map((c) => ({ id: c.id, name: c.name, personal: c.personal })),
      events: data.events.map((e) => this.presentEvent(e)),
      tasks_due: data.tasks.map((t) => ({ id: t.id, title: t.title, status: t.status, due_at: t.dueAt, list: t.list.name })),
    };
  }

  private presentEvent(e: Awaited<ReturnType<CalendarService['createEvent']>> & { occurrenceStart?: Date | null }) {
    return {
      id: e.id,
      calendar_id: e.calendarId,
      title: e.title,
      start: e.startAt,
      end: e.endAt,
      all_day: e.allDay,
      busy: e.busy,
      ...(e.location ? { location: e.location } : {}),
      ...(e.description ? { description: e.description } : {}),
      ...(e.reminders.length ? { reminders_minutes: e.reminders } : {}),
      ...(e.recurrence ? { repeats: true, occurrence_start: e.occurrenceStart ?? e.startAt } : {}),
      ...(e.taskId
        ? { task: { id: e.taskId, title: e.task?.title, status: e.task?.status }, ...(e.originalEndAt ? { planned_end: e.originalEndAt } : {}) }
        : {}),
      source: e.source,
    };
  }

  private async personalCalendar(workspaceId: string, userId: string) {
    const calendars = await this.calendar.calendarsFor(workspaceId, userId);
    return calendars.find((c) => c.ownerUserId === userId)!.id;
  }

  private async workspaceOfEvent(userId: string, eventId: string) {
    const event = await this.prisma.calendarEvent.findFirst({
      where: { id: eventId, calendar: { workspace: memberOf(userId), OR: [{ ownerUserId: null }, { ownerUserId: userId }] } },
      select: { calendar: { select: { workspaceId: true } } },
    });
    if (!event) throw new NotFoundException('Evento no encontrado o sin acceso');
    return event.calendar.workspaceId;
  }

  private daysBetween(from: string, to: string): string[] {
    const start = Date.parse(`${from}T00:00:00Z`);
    const end = Date.parse(`${to}T00:00:00Z`);
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) throw new BadRequestException('Rango de días no válido');
    const days: string[] = [];
    for (let t = start; t <= end && days.length <= MAX_FREE_DAYS; t += 86_400_000) days.push(new Date(t).toISOString().slice(0, 10));
    return days;
  }

  /** Redondea hacia arriba al siguiente cuarto de hora. */
  private roundUp(date: Date) {
    const step = 15 * 60_000;
    return new Date(Math.ceil(date.getTime() / step) * step);
  }
}
