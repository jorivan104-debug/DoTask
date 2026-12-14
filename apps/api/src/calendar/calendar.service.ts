import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CalendarRange,
  CreateCalendarEventInput,
  CreateCalendarInput,
  ScheduleTaskInput,
  UpdateCalendarEventInput,
} from '@dotask/shared';
import { PrismaService } from '../prisma/prisma.service';
import { activeTasksIn } from '../tasks/task-view';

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
  task: { select: { id: true, title: true, status: true, completedAt: true, list: { select: { id: true, name: true } } } },
} satisfies Prisma.CalendarEventSelect;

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
    const [events, tasks] = await Promise.all([
      this.prisma.calendarEvent.findMany({
        where: {
          calendarId: { in: calendars.map((c) => c.id) },
          startAt: { lt: to },
          endAt: { gt: from },
          // Bloques de tareas archivadas o de proyectos archivados: no se muestran.
          OR: [{ taskId: null }, { task: activeTasksIn(workspaceId) }],
        },
        select: EVENT_SELECT,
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
    return { calendars, events, tasks };
  }

  async createEvent(workspaceId: string, userId: string, data: CreateCalendarEventInput, source: EventSource = 'user') {
    await this.writableCalendarOrFail(data.calendarId, workspaceId, userId);
    return this.prisma.calendarEvent.create({
      data: { ...this.toData(data), calendarId: data.calendarId, createdById: userId, source },
      select: EVENT_SELECT,
    });
  }

  async updateEvent(workspaceId: string, userId: string, id: string, patch: UpdateCalendarEventInput, source: EventSource = 'user') {
    const current = await this.writableEventOrFail(id, workspaceId, userId);
    if (patch.calendarId && patch.calendarId !== current.calendarId) {
      await this.writableCalendarOrFail(patch.calendarId, workspaceId, userId);
    }
    const startAt = patch.startAt ? new Date(patch.startAt) : current.startAt;
    const endAt = patch.endAt ? new Date(patch.endAt) : current.endAt;
    if (endAt <= startAt) throw new BadRequestException('El fin debe ser posterior al inicio');
    return this.prisma.calendarEvent.update({
      where: { id },
      data: { ...this.toData(patch), ...(patch.calendarId ? { calendarId: patch.calendarId } : {}), source },
      select: EVENT_SELECT,
    });
  }

  async removeEvent(workspaceId: string, userId: string, id: string) {
    await this.writableEventOrFail(id, workspaceId, userId);
    await this.prisma.calendarEvent.delete({ where: { id } });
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

  private async writableEventOrFail(id: string, workspaceId: string, userId: string) {
    const event = await this.prisma.calendarEvent.findFirst({
      where: { id, calendar: { workspaceId, OR: [{ ownerUserId: null }, { ownerUserId: userId }] } },
      select: { id: true, calendarId: true, startAt: true, endAt: true },
    });
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }
}
