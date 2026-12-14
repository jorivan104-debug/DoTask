import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { activeTasksIn } from '../tasks/task-view';
import { PushService } from './push.service';
import { NotificationsService } from './notifications.service';
import { localDayBounds } from '../tasks/recurrence';
import { toDbDay } from '../tasks/task-view';

const OPEN_STATUS = { not: 'completed' };
const CHECK_EVERY_MS = 60 * 1000;
/** Ventanas de gracia: si el API estuvo caído, no se avisan alertas demasiado viejas. */
const REMINDER_WINDOW_MS = 60 * 60 * 1000;
const OVERDUE_WINDOW_MS = 24 * 60 * 60 * 1000;
const BATCH = 100;
/** El resumen de la mañana se envía desde su hora hasta 6 horas después (si el API estuvo caído). */
const DIGEST_WINDOW_HOURS = 6;
const DIGEST_TITLES = 3;

const alertSelect = {
  id: true,
  title: true,
  assigneeId: true,
  list: {
    select: {
      id: true,
      name: true,
      project: {
        select: {
          id: true,
          workspaceId: true,
          workspace: { select: { members: { select: { userId: true } } } },
        },
      },
    },
  },
} satisfies Prisma.TaskSelect;

type AlertTask = Prisma.TaskGetPayload<{ select: typeof alertSelect }>;

/**
 * Revisa cada minuto los recordatorios que llegaron a su hora y las tareas que
 * vencieron, y avisa por push. Cada aviso se "reclama" con un update condicional
 * (`…SentAt IS NULL`), así que nunca se envía dos veces aunque haya varias réplicas.
 */
@Injectable()
export class TaskAlertsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TaskAlertsService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private prisma: PrismaService,
    private push: PushService,
    private notifications: NotificationsService,
    private config: ConfigService,
  ) {}

  onModuleInit() {
    const disabled =
      this.config.get('NODE_ENV') === 'test' || this.config.get('TASK_ALERTS_ENABLED') === 'false';
    // La bandeja y la app de escritorio funcionan aunque no haya push.
    if (disabled) return;
    this.timer = setInterval(() => void this.runOnce(), CHECK_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(now = new Date()) {
    if (this.running) return;
    this.running = true;
    try {
      await this.sendReminders(now);
      await this.sendOverdue(now);
      await this.sendDigests(now);
    } catch (error) {
      this.logger.error(`Error revisando alertas: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  async sendReminders(now: Date) {
    const tasks = await this.prisma.task.findMany({
      where: {
        status: OPEN_STATUS,
        ...activeTasksIn(),
        reminderSentAt: null,
        remindAt: { lte: now, gte: new Date(now.getTime() - REMINDER_WINDOW_MS) },
      },
      select: alertSelect,
      take: BATCH,
    });
    for (const task of tasks) {
      if (!(await this.claim(task.id, 'reminderSentAt', now))) continue;
      await this.notifications.notify(this.recipients(task), {
        kind: 'reminder',
        taskId: task.id,
        title: 'Recordatorio',
        body: task.title,
        url: this.taskUrl(task),
        tag: `reminder-${task.id}`,
      });
    }
  }

  async sendOverdue(now: Date) {
    const tasks = await this.prisma.task.findMany({
      where: {
        status: OPEN_STATUS,
        ...activeTasksIn(),
        overdueNotifiedAt: null,
        dueAt: { lte: now, gte: new Date(now.getTime() - OVERDUE_WINDOW_MS) },
      },
      select: alertSelect,
      take: BATCH,
    });
    for (const task of tasks) {
      if (!(await this.claim(task.id, 'overdueNotifiedAt', now))) continue;
      await this.notifications.notify(this.recipients(task), {
        kind: 'overdue',
        taskId: task.id,
        title: 'Tarea vencida',
        body: `${task.title} · ${task.list.name}`,
        url: this.taskUrl(task),
        tag: `overdue-${task.id}`,
      });
    }
  }

  /**
   * Resumen de la mañana: a la hora elegida por cada usuario (7:00 por defecto, en su zona
   * horaria) le avisa cuántas tareas tiene para hoy y cuántas vencidas. Una vez al día.
   */
  async sendDigests(now: Date) {
    const users = await this.prisma.user.findMany({
      where: { digestHour: { not: null }, timezone: { not: null } },
      select: { id: true, timezone: true, digestHour: true, lastDigestDay: true },
    });
    for (const user of users) {
      let bounds: ReturnType<typeof localDayBounds>;
      try {
        bounds = localDayBounds(now, user.timezone!);
      } catch {
        continue; // zona horaria no válida
      }
      const hour = user.digestHour!;
      if (bounds.hour < hour || bounds.hour >= hour + DIGEST_WINDOW_HOURS) continue;
      const today = toDbDay(bounds.day);
      if (user.lastDigestDay && user.lastDigestDay.getTime() >= today.getTime()) continue;

      // Reclamar el día evita duplicados entre réplicas.
      const { count } = await this.prisma.user.updateMany({
        where: { id: user.id, OR: [{ lastDigestDay: null }, { lastDigestDay: { lt: today } }] },
        data: { lastDigestDay: today },
      });
      if (count !== 1) continue;

      const tasks = await this.prisma.task.findMany({
        where: {
          status: OPEN_STATUS,
          archivedAt: null,
          list: { project: { archivedAt: null, workspace: { members: { some: { userId: user.id } } } } },
          OR: [{ assigneeId: user.id }, { assigneeId: null }],
          AND: [
            {
              OR: [
                { dueAt: { lt: bounds.end } },
                { myDayEntries: { some: { userId: user.id, day: today } } },
              ],
            },
          ],
        },
        select: { title: true, dueAt: true, list: { select: { project: { select: { workspaceId: true } } } } },
        orderBy: [{ dueAt: { sort: 'asc', nulls: 'last' } }],
        take: 200,
      });
      if (tasks.length === 0) continue;

      const overdue = tasks.filter((t) => t.dueAt && t.dueAt < bounds.start).length;
      const forToday = tasks.length - overdue;
      const parts = [
        forToday ? `${forToday} ${forToday === 1 ? 'tarea' : 'tareas'} para hoy` : null,
        overdue ? `${overdue} ${overdue === 1 ? 'vencida' : 'vencidas'}` : null,
      ].filter(Boolean);
      const titles = tasks.slice(0, DIGEST_TITLES).map((t) => t.title).join(', ');
      const more = tasks.length > DIGEST_TITLES ? '…' : '';

      await this.notifications.notify([user.id], {
        kind: 'digest',
        title: 'Buenos días: tu día en DoTask',
        body: `Tienes ${parts.join(' y ')}: ${titles}${more}`,
        url: `/workspaces/${tasks[0]!.list.project.workspaceId}/mi-dia`,
        tag: `digest-${bounds.day}`,
      });
    }
  }

  /** Avisa al responsable; si la tarea no tiene, a los miembros del espacio. */
  recipients(task: AlertTask): string[] {
    if (task.assigneeId) return [task.assigneeId];
    return task.list.project.workspace.members.map((m) => m.userId);
  }

  private taskUrl(task: AlertTask) {
    return `/workspaces/${task.list.project.workspaceId}/l/${task.list.id}?tarea=${task.id}`;
  }

  private async claim(taskId: string, field: 'reminderSentAt' | 'overdueNotifiedAt', now: Date) {
    const { count } = await this.prisma.task.updateMany({
      where: { id: taskId, [field]: null },
      data: { [field]: now },
    });
    return count === 1;
  }
}
