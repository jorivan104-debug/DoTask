import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { DayContext, SmartListKind } from '@dotask/shared';
import { PrismaService } from '../prisma/prisma.service';
import { activeTasksIn, LIVE_LIST, taskSummarySelect, toDbDay, toTaskSummary, type TaskSummaryDto } from '../tasks/task-view';

export { toDbDay } from '../tasks/task-view';

/** Pendiente = cualquier estado salvo completada (aplazadas y en espera incluidas, como en To Do). */
const OPEN_STATUS = { not: 'completed' };
const SUGGESTION_LIMIT = 20;
const UPCOMING_DAYS = 7;

export interface MyDaySuggestions {
  fromEarlierDays: TaskSummaryDto[];
  overdue: TaskSummaryDto[];
  today: TaskSummaryDto[];
  upcoming: TaskSummaryDto[];
  important: TaskSummaryDto[];
}

type Row = Prisma.TaskGetPayload<{ select: ReturnType<typeof taskSummarySelect> }>;

/**
 * Listas inteligentes al estilo Microsoft To Do (Mi día, Importante, Planeado,
 * Asignado a mí, Tareas), la vista de una lista y la navegación de la barra
 * lateral. Recibe el `workspaceId` ya validado por el controlador.
 */
@Injectable()
export class SmartListsService {
  constructor(private prisma: PrismaService) {}

  /** Tareas activas del espacio (sin archivadas ni de proyectos archivados). */
  private inWorkspace(workspaceId: string): Prisma.TaskWhereInput {
    return activeTasksIn(workspaceId);
  }

  whereFor(kind: SmartListKind, userId: string, ctx: DayContext): Prisma.TaskWhereInput {
    switch (kind) {
      case 'my-day':
        // Incluye las completadas hoy para mostrarlas en la sección "Completadas".
        return { myDayEntries: { some: { userId, day: toDbDay(ctx.day) } } };
      case 'important':
        return { importance: 'high', status: OPEN_STATUS };
      case 'planned':
        return { dueAt: { not: null }, status: OPEN_STATUS };
      case 'assigned':
        return { assigneeId: userId, status: OPEN_STATUS };
      case 'all':
        return { status: OPEN_STATUS };
    }
  }

  async list(kind: SmartListKind, workspaceId: string, userId: string, ctx: DayContext) {
    const tasks = await this.prisma.task.findMany({
      where: { ...this.inWorkspace(workspaceId), ...this.whereFor(kind, userId, ctx) },
      select: taskSummarySelect(userId),
      orderBy:
        kind === 'planned'
          ? [{ dueAt: 'asc' }, { createdAt: 'asc' }]
          : [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
      take: 500,
    });
    // Mi día tiene su propio orden (arrastrando); a igual orden, el de siempre.
    if (kind === 'my-day') {
      const order = (t: (typeof tasks)[number]) => t.myDayEntries[0]?.sortOrder ?? 0;
      tasks.sort((a, b) => order(a) - order(b));
    }
    return tasks.map((t) => toTaskSummary(t, ctx.day));
  }

  /** Todas las tareas de una lista (pendientes y completadas) en el orden de la lista. */
  async listTasks(workspaceId: string, listId: string, userId: string, ctx: DayContext) {
    const list = await this.prisma.taskList.findFirst({
      where: { id: listId, ...LIVE_LIST, project: { workspaceId } },
      select: { id: true, name: true, project: { select: { id: true, name: true, archivedAt: true } } },
    });
    if (!list) throw new NotFoundException('TaskList not found');
    // Las tareas archivadas no salen en la lista: se consultan en «Archivo».
    const tasks = await this.prisma.task.findMany({
      where: { listId, archivedAt: null },
      select: taskSummarySelect(userId),
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      take: 1000,
    });
    return { list, tasks: tasks.map((t) => toTaskSummary(t, ctx.day)) };
  }

  /** Pendientes por lista inteligente, para los contadores de la barra lateral. */
  async counts(workspaceId: string, userId: string, ctx: DayContext) {
    const base = this.inWorkspace(workspaceId);
    const count = (where: Prisma.TaskWhereInput) =>
      this.prisma.task.count({ where: { ...base, ...where } });
    const [myDay, important, planned, assigned, all, overdue] = await Promise.all([
      count({ myDayEntries: { some: { userId, day: toDbDay(ctx.day) } }, status: OPEN_STATUS }),
      count(this.whereFor('important', userId, ctx)),
      count(this.whereFor('planned', userId, ctx)),
      count(this.whereFor('assigned', userId, ctx)),
      count(this.whereFor('all', userId, ctx)),
      count({ dueAt: { lt: new Date() }, status: OPEN_STATUS }),
    ]);
    return { myDay, important, planned, assigned, all, overdue };
  }

  /**
   * Sugerencias para planear el día, como el panel "Sugerencias" de To Do: lo que quedó
   * pendiente de días anteriores, lo vencido, lo que vence hoy, lo próximo y lo importante.
   * Cada tarea aparece en una sola sección y nunca si ya está en Mi día de hoy.
   */
  async suggestions(workspaceId: string, userId: string, ctx: DayContext): Promise<MyDaySuggestions> {
    const today = toDbDay(ctx.day);
    const dayStart = new Date(ctx.dayStart);
    const dayEnd = new Date(ctx.dayEnd);
    const upcomingEnd = new Date(dayEnd.getTime() + UPCOMING_DAYS * 24 * 60 * 60 * 1000);
    const base: Prisma.TaskWhereInput = {
      ...this.inWorkspace(workspaceId),
      status: OPEN_STATUS,
      NOT: { myDayEntries: { some: { userId, day: today } } },
    };
    const find = (where: Prisma.TaskWhereInput, orderBy: Prisma.TaskOrderByWithRelationInput[]) =>
      this.prisma.task.findMany({
        where: { ...base, ...where },
        select: taskSummarySelect(userId),
        orderBy,
        take: SUGGESTION_LIMIT,
      });

    const [fromEarlierDays, overdue, todayTasks, upcoming, important] = await Promise.all([
      find({ myDayEntries: { some: { userId, day: { lt: today } } } }, [{ createdAt: 'asc' }]),
      find({ dueAt: { lt: dayStart } }, [{ dueAt: 'desc' }]),
      find(
        {
          OR: [
            { dueAt: { gte: dayStart, lt: dayEnd } },
            { remindAt: { gte: dayStart, lt: dayEnd } },
            { startAt: { gte: dayStart, lt: dayEnd } },
          ],
        },
        [{ dueAt: { sort: 'asc', nulls: 'last' } }],
      ),
      find({ dueAt: { gte: dayEnd, lt: upcomingEnd } }, [{ dueAt: 'asc' }]),
      find({ importance: 'high' }, [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }]),
    ]);

    const seen = new Set<string>();
    const unique = (tasks: Row[]) =>
      tasks.filter((t) => !seen.has(t.id) && seen.add(t.id)).map((t) => toTaskSummary(t, ctx.day));

    return {
      fromEarlierDays: unique(fromEarlierDays),
      overdue: unique(overdue),
      today: unique(todayTasks),
      upcoming: unique(upcoming),
      important: unique(important),
    };
  }

  async addToMyDay(workspaceId: string, userId: string, taskId: string, day: string) {
    await this.assertTaskInWorkspace(workspaceId, taskId);
    const dbDay = toDbDay(day);
    const current = await this.prisma.myDayEntry.findUnique({ where: { userId_taskId: { userId, taskId } }, select: { day: true } });
    if (current?.day.getTime() === dbDay.getTime()) return { taskId, day, inMyDay: true };
    // Lo que se añade va al final de Mi día.
    const last = await this.prisma.myDayEntry.aggregate({ where: { userId, day: dbDay }, _max: { sortOrder: true } });
    const sortOrder = (last._max.sortOrder ?? -1) + 1;
    await this.prisma.myDayEntry.upsert({
      where: { userId_taskId: { userId, taskId } },
      create: { userId, taskId, day: dbDay, sortOrder },
      update: { day: dbDay, sortOrder },
    });
    return { taskId, day, inMyDay: true };
  }

  /** Nuevo orden de Mi día (al arrastrar). Las ids deben estar en Mi día de ese día. */
  async reorderMyDay(userId: string, day: string, ids: string[]) {
    const dbDay = toDbDay(day);
    const count = await this.prisma.myDayEntry.count({ where: { userId, day: dbDay, taskId: { in: ids } } });
    if (count !== ids.length) throw new BadRequestException('Alguna tarea no está en Mi día');
    await this.prisma.$transaction(
      ids.map((taskId, sortOrder) => this.prisma.myDayEntry.update({ where: { userId_taskId: { userId, taskId } }, data: { sortOrder } })),
    );
    return { day, ids };
  }

  async removeFromMyDay(workspaceId: string, userId: string, taskId: string) {
    await this.assertTaskInWorkspace(workspaceId, taskId);
    await this.prisma.myDayEntry.deleteMany({ where: { userId, taskId } });
    return { taskId, inMyDay: false };
  }

  /** Proyectos con sus listas y el número de tareas pendientes de cada lista. */
  async navigation(workspaceId: string) {
    const projects = await this.prisma.project.findMany({
      where: { workspaceId, archivedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        name: true,
        taskLists: {
          where: LIVE_LIST,
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            name: true,
            _count: { select: { tasks: { where: { status: OPEN_STATUS, archivedAt: null } } } },
          },
        },
      },
    });
    return projects.map((p) => ({
      id: p.id,
      name: p.name,
      lists: p.taskLists.map((l) => ({ id: l.id, name: l.name, openCount: l._count.tasks })),
    }));
  }

  /**
   * «Archivo» del espacio: proyectos archivados (con cuántas listas y tareas tienen)
   * y tareas archivadas o canceladas una a una, lo más reciente primero.
   */
  async archive(workspaceId: string, userId: string, ctx: DayContext) {
    const [projects, lists, tasks] = await Promise.all([
      this.prisma.project.findMany({
        where: { workspaceId, archivedAt: { not: null }, deletedAt: null },
        orderBy: { archivedAt: 'desc' },
        select: {
          id: true,
          name: true,
          description: true,
          archivedAt: true,
          // Tareas del proyecto, sin las que ya se habían archivado una a una.
          taskLists: {
            where: { deletedAt: null },
            select: { _count: { select: { tasks: { where: { OR: [{ archivedAt: null }, { archiveReason: { in: ['project', 'list'] } }] } } } } },
          },
          _count: { select: { taskLists: { where: { deletedAt: null } } } },
        },
        take: 200,
      }),
      // Listas archivadas de proyectos activos (las de un proyecto archivado van con él).
      this.prisma.taskList.findMany({
        where: { archivedAt: { not: null }, deletedAt: null, project: { workspaceId, archivedAt: null } },
        orderBy: { archivedAt: 'desc' },
        select: {
          id: true,
          name: true,
          archivedAt: true,
          project: { select: { id: true, name: true } },
          _count: { select: { tasks: { where: { archiveReason: 'list' } } } },
        },
        take: 200,
      }),
      this.prisma.task.findMany({
        // Las archivadas junto con su proyecto o lista se ven con ellos, no aquí.
        where: {
          archivedAt: { not: null },
          archiveReason: { in: ['archived', 'cancelled'] },
          list: { ...LIVE_LIST, project: { workspaceId, archivedAt: null } },
        },
        orderBy: { archivedAt: 'desc' },
        select: taskSummarySelect(userId),
        take: 500,
      }),
    ]);
    return {
      projects: projects.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        archivedAt: p.archivedAt,
        listCount: p._count.taskLists,
        taskCount: p.taskLists.reduce((sum, l) => sum + l._count.tasks, 0),
      })),
      lists: lists.map((l) => ({ id: l.id, name: l.name, archivedAt: l.archivedAt, project: l.project, taskCount: l._count.tasks })),
      tasks: tasks.map((t) => toTaskSummary(t, ctx.day)),
    };
  }

  private async assertTaskInWorkspace(workspaceId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({
      // Las tareas archivadas no se pueden planear en Mi día.
      where: { id: taskId, ...this.inWorkspace(workspaceId) },
      select: { id: true },
    });
    if (!task) throw new NotFoundException('Task not found');
  }
}
