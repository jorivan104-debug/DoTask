import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CalendarRange,
  CreateCalendarEventInput,
  CreateCalendarInput,
  DeleteCalendarEventInput,
  Recurrence,
  ScheduleTaskInput,
  UpdateCalendarEventInput,
} from '@dotask/shared';
import { PrismaService } from '../prisma/prisma.service';
import { activeTasksIn } from '../tasks/task-view';
import { countBefore, dayBefore, expandOccurrences, isOccurrence } from './occurrences';

export type EventSource = 'user' | 'claude';

const CALENDAR_SELECT = { id: true, name: true, color: true, ownerUserId: true, source: true } as const;

const EVENT_SELECT = {
  id: true,
  calendarId: true,
  title: true,
  description: true,
  location: true,
  startAt: true,
  endAt: true,
  originalEndAt: true,
  allDay: true,
  timezone: true,
  recurrence: true,
  color: true,
  busy: true,
  reminders: true,
  taskId: true,
  source: true,
  /** Id de la copia en Google Calendar (si se copió). */
  externalId: true,
  task: { select: { id: true, title: true, status: true, completedAt: true, list: { select: { id: true, name: true } } } },
} satisfies Prisma.CalendarEventSelect;

const EXCEPTION_SELECT = {
  originalStart: true,
  cancelled: true,
  startAt: true,
  endAt: true,
  title: true,
} satisfies Prisma.CalendarEventExceptionSelect;

/** Lo que hace falta del evento actual para cambiarlo o partir su serie. */
const CURRENT_SELECT = {
  id: true,
  calendarId: true,
  title: true,
  description: true,
  location: true,
  startAt: true,
  endAt: true,
  allDay: true,
  timezone: true,
  recurrence: true,
  color: true,
  busy: true,
  reminders: true,
  taskId: true,
  exceptions: { select: EXCEPTION_SELECT },
} satisfies Prisma.CalendarEventSelect;

type CurrentEvent = Prisma.CalendarEventGetPayload<{ select: typeof CURRENT_SELECT }>;

/** Bloque de tarea por defecto al reservar tiempo sin indicar fin. */
export const DEFAULT_BLOCK_MINUTES = 60;

/**
 * Calendario estilo Google: calendarios personales y uno del espacio, eventos y
 * bloques de tiempo reservados para tareas.
 */
@Injectable()
export class CalendarService {
  constructor(private prisma: PrismaService) {}

  /** Los calendarios que ve el usuario: el del espacio y los suyos. Crea los de serie la primera vez. */
  async calendarsFor(workspaceId: string, userId: string) {
    const visible = { workspaceId, OR: [{ ownerUserId: null }, { ownerUserId: userId }] };
    let calendars = await this.prisma.calendar.findMany({ where: visible, select: CALENDAR_SELECT, orderBy: { createdAt: 'asc' } });
    const hasShared = calendars.some((c) => c.ownerUserId === null);
    const hasPersonal = calendars.some((c) => c.ownerUserId === userId);
    if (!hasShared || !hasPersonal) {
      const workspace = await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } });
      const data: Prisma.CalendarCreateManyInput[] = [];
      if (!hasPersonal) data.push({ workspaceId, ownerUserId: userId, name: 'Mi calendario', color: 'blue' });
      if (!hasShared) data.push({ workspaceId, ownerUserId: null, name: workspace?.name ?? 'Espacio', color: 'green' });
      await this.prisma.calendar.createMany({ data });
      calendars = await this.prisma.calendar.findMany({ where: visible, select: CALENDAR_SELECT, orderBy: { createdAt: 'asc' } });
    }
    return calendars.map((c) => ({ ...c, personal: c.ownerUserId !== null }));
  }

  async createCalendar(workspaceId: string, userId: string, data: CreateCalendarInput) {
    const calendar = await this.prisma.calendar.create({
      data: { workspaceId, ownerUserId: userId, name: data.name, color: data.color },
      select: CALENDAR_SELECT,
    });
    return { ...calendar, personal: true };
  }

  /**
   * Todo lo del rango: eventos (y bloques de tarea) que se cruzan con él, y las tareas
   * activas que vencen en él (se pintan en la fila «Todo el día», como en Google).
   */
  async range(workspaceId: string, userId: string, range: CalendarRange) {
    const calendars = await this.calendarsFor(workspaceId, userId);
    const from = new Date(range.from);
    const to = new Date(range.to);
    const [rows, tasks] = await Promise.all([
      this.prisma.calendarEvent.findMany({
        where: {
          calendarId: { in: calendars.map((c) => c.id) },
          startAt: { lt: to },
          AND: [
            // Los que se repiten pueden tener repeticiones en el rango aunque el primero sea viejo.
            { OR: [{ endAt: { gt: from } }, { recurrence: { not: Prisma.DbNull } }] },
            // Bloques de tareas archivadas o de proyectos archivados: no se muestran.
            { OR: [{ taskId: null }, { task: activeTasksIn(workspaceId) }] },
          ],
        },
        select: { ...EVENT_SELECT, exceptions: { select: EXCEPTION_SELECT } },
        orderBy: { startAt: 'asc' },
        take: 2000,
      }),
      this.prisma.task.findMany({
        where: { ...activeTasksIn(workspaceId), dueAt: { gte: from, lt: to } },
        select: { id: true, title: true, status: true, dueAt: true, importance: true, list: { select: { id: true, name: true } } },
        orderBy: { dueAt: 'asc' },
        take: 1000,
      }),
    ]);
    const events = rows
      .flatMap(({ exceptions, ...event }) => {
        if (!event.recurrence) return [{ ...event, occurrenceStart: null as Date | null, recurring: false }];
        return expandOccurrences(
          { ...event, recurrence: event.recurrence as Recurrence, exceptions },
          from,
          to,
        ).map((o) => ({
          ...event,
          occurrenceStart: o.originalStart as Date | null,
          title: o.title ?? event.title,
          startAt: o.startAt,
          endAt: o.endAt,
          recurring: true,
        }));
      })
      .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
    return { calendars, events, tasks };
  }

  async createEvent(workspaceId: string, userId: string, data: CreateCalendarEventInput, source: EventSource = 'user') {
    await this.writableCalendarOrFail(data.calendarId, workspaceId, userId);
    return this.prisma.calendarEvent.create({
      data: { ...this.toData(data), calendarId: data.calendarId, createdById: userId, source },
      select: EVENT_SELECT,
    });
  }

  /**
   * Cambia un evento. Si se repite, `scope` dice a qué repeticiones afecta, como en Google:
   * `this` (solo la de `occurrenceStart`), `following` (esa y las siguientes: parte la serie)
   * o `all` (toda la serie; si se movió una repetición, la serie entera se corre igual).
   */
  async updateEvent(workspaceId: string, userId: string, id: string, patch: UpdateCalendarEventInput, source: EventSource = 'user') {
    const { scope = 'all', occurrenceStart, ...fields } = patch;
    const current = await this.writableEventOrFail(id, workspaceId, userId);
    if (fields.calendarId && fields.calendarId !== current.calendarId) {
      await this.writableCalendarOrFail(fields.calendarId, workspaceId, userId);
    }
    const occurrence = occurrenceStart ? new Date(occurrenceStart) : null;
    if (!current.recurrence || scope === 'all' || !occurrence) return this.updateSeries(current, fields, occurrence, source);
    if (!isOccurrence(this.series(current), occurrence)) throw new BadRequestException('Esa repetición no existe');

    if (scope === 'this') {
      const existing = current.exceptions.find((e) => e.originalStart.getTime() === occurrence.getTime());
      const prevStart = existing?.startAt ?? occurrence;
      const prevEnd = existing?.endAt ?? new Date(occurrence.getTime() + this.duration(current));
      const startAt = fields.startAt ? new Date(fields.startAt) : prevStart;
      const endAt = fields.endAt ? new Date(fields.endAt) : new Date(startAt.getTime() + (prevEnd.getTime() - prevStart.getTime()));
      if (endAt <= startAt) throw new BadRequestException('El fin debe ser posterior al inicio');
      const data = { cancelled: false, startAt, endAt, title: fields.title ?? existing?.title ?? null };
      await this.prisma.calendarEventException.upsert({
        where: { eventId_originalStart: { eventId: id, originalStart: occurrence } },
        create: { eventId: id, originalStart: occurrence, ...data },
        update: data,
      });
      return this.eventById(id);
    }

    // following
    if (occurrence.getTime() <= current.startAt.getTime()) return this.updateSeries(current, fields, occurrence, source);
    const startAt = fields.startAt ? new Date(fields.startAt) : occurrence;
    const endAt = fields.endAt ? new Date(fields.endAt) : new Date(startAt.getTime() + this.duration(current));
    if (endAt <= startAt) throw new BadRequestException('El fin debe ser posterior al inicio');
    return this.prisma.$transaction(async (tx) => {
      const rest = await this.truncateSeries(tx, current, occurrence);
      const { calendarId, title, description, location, allDay, timezone, color, busy, reminders, taskId } = current;
      const base = { calendarId, title };
      return tx.calendarEvent.create({
        data: {
          ...base,
          description,
          location,
          allDay,
          timezone,
          color,
          busy,
          reminders,
          taskId,
          ...this.toData(fields),
          startAt,
          endAt,
          recurrence: fields.recurrence !== undefined ? (fields.recurrence ?? Prisma.DbNull) : (rest as Prisma.InputJsonValue),
          ...(fields.calendarId ? { calendarId: fields.calendarId } : {}),
          createdById: userId,
          source,
        },
        select: EVENT_SELECT,
      });
    });
  }

  /** Borra un evento; si se repite, solo esta repetición, esta y las siguientes, o toda la serie. */
  async removeEvent(workspaceId: string, userId: string, id: string, options: DeleteCalendarEventInput = {}) {
    const current = await this.writableEventOrFail(id, workspaceId, userId);
    const occurrence = options.occurrenceStart ? new Date(options.occurrenceStart) : null;
    const scope = options.scope ?? 'all';
    if (!current.recurrence || scope === 'all' || !occurrence || (scope === 'following' && occurrence <= current.startAt)) {
      await this.prisma.calendarEvent.delete({ where: { id } });
      return;
    }
    if (!isOccurrence(this.series(current), occurrence)) throw new BadRequestException('Esa repetición no existe');
    if (scope === 'this') {
      const data = { cancelled: true, startAt: null, endAt: null, title: null };
      await this.prisma.calendarEventException.upsert({
        where: { eventId_originalStart: { eventId: id, originalStart: occurrence } },
        create: { eventId: id, originalStart: occurrence, ...data },
        update: data,
      });
      return;
    }
    await this.prisma.$transaction((tx) => this.truncateSeries(tx, current, occurrence));
  }

  private async updateSeries(current: CurrentEvent, fields: Omit<UpdateCalendarEventInput, 'scope' | 'occurrenceStart'>, occurrence: Date | null, source: EventSource) {
    let startAt = fields.startAt ? new Date(fields.startAt) : current.startAt;
    let endAt = fields.endAt ? new Date(fields.endAt) : current.endAt;
    // Se movió una repetición de la serie: toda la serie se corre lo mismo.
    if (current.recurrence && occurrence && fields.startAt) {
      const newStart = new Date(fields.startAt);
      const span = (fields.endAt ? new Date(fields.endAt).getTime() : newStart.getTime() + this.duration(current)) - newStart.getTime();
      startAt = new Date(current.startAt.getTime() + newStart.getTime() - occurrence.getTime());
      endAt = new Date(startAt.getTime() + span);
    }
    if (endAt <= startAt) throw new BadRequestException('El fin debe ser posterior al inicio');
    // Si cambia la hora o la regla, las excepciones ya no apuntan a repeticiones reales.
    const resetExceptions =
      current.recurrence && (startAt.getTime() !== current.startAt.getTime() || fields.recurrence !== undefined);
    const data = {
      ...this.toData(fields),
      startAt,
      endAt,
      ...(fields.calendarId ? { calendarId: fields.calendarId } : {}),
      source,
    };
    if (!resetExceptions) {
      return this.prisma.calendarEvent.update({ where: { id: current.id }, data, select: EVENT_SELECT });
    }
    const [, updated] = await this.prisma.$transaction([
      this.prisma.calendarEventException.deleteMany({ where: { eventId: current.id } }),
      this.prisma.calendarEvent.update({ where: { id: current.id }, data, select: EVENT_SELECT }),
    ]);
    return updated;
  }

  /**
   * Corta la serie justo antes de `occurrence` y devuelve la regla para lo que queda
   * (con el número de repeticiones restantes, si la serie era numerada).
   */
  private async truncateSeries(tx: Prisma.TransactionClient, current: CurrentEvent, occurrence: Date): Promise<Recurrence> {
    const recurrence = current.recurrence as Recurrence;
    let before: Recurrence;
    let rest: Recurrence = recurrence;
    if (recurrence.range.type === 'numbered') {
      const done = countBefore(this.series(current), occurrence);
      before = { ...recurrence, range: { type: 'numbered', numberOfOccurrences: done } };
      rest = { ...recurrence, range: { type: 'numbered', numberOfOccurrences: Math.max(1, (recurrence.range.numberOfOccurrences ?? 1) - done) } };
    } else {
      before = { ...recurrence, range: { type: 'endDate', endDate: dayBefore(occurrence, current.timezone) } };
    }
    await tx.calendarEventException.deleteMany({ where: { eventId: current.id, originalStart: { gte: occurrence } } });
    await tx.calendarEvent.update({ where: { id: current.id }, data: { recurrence: before as Prisma.InputJsonValue } });
    return rest;
  }

  private series(current: CurrentEvent) {
    return { startAt: current.startAt, recurrence: current.recurrence as Recurrence | null, timezone: current.timezone };
  }

  private duration(current: CurrentEvent) {
    return current.endAt.getTime() - current.startAt.getTime();
  }

  private eventById(id: string) {
    return this.prisma.calendarEvent.findUniqueOrThrow({ where: { id }, select: EVENT_SELECT });
  }

  /** Reserva tiempo para una tarea: un evento ligado a ella, por defecto en el calendario personal. */
  async scheduleTask(workspaceId: string, userId: string, taskId: string, input: ScheduleTaskInput, source: EventSource = 'user') {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, ...activeTasksIn(workspaceId) },
      select: { id: true, title: true },
    });
    if (!task) throw new NotFoundException('Task not found');
    const calendarId =
      input.calendarId ?? (await this.calendarsFor(workspaceId, userId)).find((c) => c.ownerUserId === userId)!.id;
    await this.writableCalendarOrFail(calendarId, workspaceId, userId);
    return this.prisma.calendarEvent.create({
      data: {
        calendarId,
        title: task.title,
        startAt: new Date(input.startAt),
        endAt: new Date(input.endAt),
        taskId: task.id,
        createdById: userId,
        source,
      },
      select: EVENT_SELECT,
    });
  }

  private toData(data: UpdateCalendarEventInput): Prisma.CalendarEventUncheckedUpdateInput & Prisma.CalendarEventUncheckedCreateInput {
    const { calendarId: _calendarId, startAt, endAt, recurrence, ...rest } = data;
    void _calendarId;
    return {
      ...rest,
      ...(startAt ? { startAt: new Date(startAt) } : {}),
      ...(endAt ? { endAt: new Date(endAt) } : {}),
      ...(recurrence !== undefined ? { recurrence: recurrence ?? Prisma.DbNull } : {}),
    } as Prisma.CalendarEventUncheckedUpdateInput & Prisma.CalendarEventUncheckedCreateInput;
  }

  /** Personal: solo su dueño. Del espacio: cualquier miembro (la membresía se comprueba en el controlador). */
  private async writableCalendarOrFail(calendarId: string, workspaceId: string, userId: string) {
    const calendar = await this.prisma.calendar.findFirst({
      where: { id: calendarId, workspaceId },
      select: { id: true, ownerUserId: true },
    });
    if (!calendar || (calendar.ownerUserId !== null && calendar.ownerUserId !== userId)) {
      throw new NotFoundException('Calendar not found');
    }
    return calendar;
  }

  private async writableEventOrFail(id: string, workspaceId: string, userId: string): Promise<CurrentEvent> {
    const event = await this.prisma.calendarEvent.findFirst({
      where: { id, calendar: { workspaceId, OR: [{ ownerUserId: null }, { ownerUserId: userId }] } },
      select: CURRENT_SELECT,
    });
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }
}
