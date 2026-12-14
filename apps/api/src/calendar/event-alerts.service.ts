import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type { Recurrence } from '@dotask/shared';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { activeTasksIn } from '../tasks/task-view';
import { expandOccurrences } from './occurrences';

const CHECK_EVERY_MS = 60 * 1000;
/** Si el API estuvo caído, no se envían avisos de hace más de una hora. */
const LATE_WINDOW_MS = 60 * 60 * 1000;
/** El aviso más anticipado que se puede pedir: 4 semanas. */
const MAX_LEAD_MS = 40320 * 60 * 1000;
const BATCH = 500;

const ALERT_SELECT = {
  id: true,
  title: true,
  startAt: true,
  endAt: true,
  timezone: true,
  recurrence: true,
  reminders: true,
  calendar: {
    select: {
      workspaceId: true,
      ownerUserId: true,
      workspace: { select: { members: { select: { userId: true } } } },
    },
  },
  exceptions: { select: { originalStart: true, cancelled: true, startAt: true, endAt: true, title: true } },
} satisfies Prisma.CalendarEventSelect;

type AlertEvent = Prisma.CalendarEventGetPayload<{ select: typeof ALERT_SELECT }>;

/** «Empieza ahora», «Empieza en 10 min», «Empieza en 1 h 30 min», «Empieza en 1 día». */
export function startsIn(minutes: number): string {
  if (minutes <= 0) return 'Empieza ahora';
  const days = Math.floor(minutes / 1440);
  if (days && minutes % 1440 === 0) return `Empieza en ${days} ${days === 1 ? 'día' : 'días'}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `Empieza en ${m} min`;
  return `Empieza en ${h} h${m ? ` ${m} min` : ''}`;
}

/**
 * Avisos de eventos del calendario: cada minuto busca las repeticiones cuyo aviso
 * («10 minutos antes», «1 día antes»…) ya llegó y avisa por push y en la campana.
 * Cada aviso queda registrado en `calendar_event_notifications` (único por evento,
 * repetición y minutos), así que no se envía dos veces aunque haya varias réplicas.
 */
@Injectable()
export class EventAlertsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventAlertsService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private config: ConfigService,
  ) {}

  onModuleInit() {
    const disabled =
      this.config.get('NODE_ENV') === 'test' || this.config.get('TASK_ALERTS_ENABLED') === 'false';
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
      await this.sendDue(now);
    } catch (error) {
      this.logger.error(`Error revisando avisos de eventos: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  async sendDue(now: Date) {
    const horizon = new Date(now.getTime() + MAX_LEAD_MS);
    const events = await this.prisma.calendarEvent.findMany({
      where: {
        reminders: { isEmpty: false },
        startAt: { lt: horizon },
        AND: [
          { OR: [{ startAt: { gte: new Date(now.getTime() - LATE_WINDOW_MS) } }, { recurrence: { not: Prisma.DbNull } }] },
          { OR: [{ taskId: null }, { task: activeTasksIn() }] },
        ],
      },
      select: ALERT_SELECT,
      take: BATCH,
    });
    for (const event of events) {
      for (const due of this.dueAlerts(event, now)) {
        if (!(await this.claim(event.id, due.occurrenceStart, due.minutes))) continue;
        await this.notifications.notify(this.recipients(event), {
          kind: 'event',
          title: due.title,
          body: startsIn(due.minutes),
          url: `/workspaces/${event.calendar.workspaceId}/calendario`,
          tag: `event-${event.id}-${due.occurrenceStart.getTime()}`,
        });
      }
    }
  }

  /** Avisos de un evento cuya hora ya llegó (y no hace más de una hora). */
  dueAlerts(event: Pick<AlertEvent, 'title' | 'startAt' | 'endAt' | 'timezone' | 'recurrence' | 'reminders' | 'exceptions'>, now: Date) {
    const occurrences = expandOccurrences(
      { ...event, recurrence: (event.recurrence as Recurrence | null) ?? null },
      new Date(now.getTime() - LATE_WINDOW_MS),
      new Date(now.getTime() + MAX_LEAD_MS),
    );
    const due: { occurrenceStart: Date; minutes: number; title: string }[] = [];
    for (const occurrence of occurrences) {
      if (occurrence.startAt.getTime() < now.getTime() - LATE_WINDOW_MS) continue;
      for (const minutes of event.reminders) {
        const fireAt = occurrence.startAt.getTime() - minutes * 60_000;
        if (fireAt <= now.getTime() && fireAt > now.getTime() - LATE_WINDOW_MS) {
          due.push({ occurrenceStart: occurrence.originalStart, minutes, title: occurrence.title ?? event.title });
        }
      }
    }
    return due;
  }

  /** Calendario personal: su dueño. Del espacio: todos los miembros. */
  recipients(event: AlertEvent): string[] {
    if (event.calendar.ownerUserId) return [event.calendar.ownerUserId];
    return event.calendar.workspace.members.map((m) => m.userId);
  }

  private async claim(eventId: string, occurrenceStart: Date, minutesBefore: number) {
    const { count } = await this.prisma.calendarEventNotification.createMany({
      data: [{ eventId, occurrenceStart, minutesBefore }],
      skipDuplicates: true,
    });
    return count === 1;
  }
}
