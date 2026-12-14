import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PushService, type PushPayload } from './push.service';

export type NotificationKind = 'reminder' | 'overdue' | 'digest' | 'event' | 'test';

export interface NotifyInput extends PushPayload {
  kind: NotificationKind;
  taskId?: string;
}

const SELECT = { id: true, kind: true, title: true, body: true, url: true, taskId: true, createdAt: true, readAt: true } as const;

/**
 * Punto único para avisar a usuarios: guarda la alerta en su bandeja (la leen la campana
 * de la web y la app de escritorio) y la envía por push a sus celulares y navegadores.
 */
@Injectable()
export class NotificationsService {
  constructor(
    private prisma: PrismaService,
    private push: PushService,
  ) {}

  async notify(userIds: string[], input: NotifyInput) {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return 0;
    await this.prisma.notification.createMany({
      data: ids.map((userId) => ({
        userId,
        kind: input.kind,
        title: input.title,
        body: input.body,
        url: input.url,
        taskId: input.taskId ?? null,
      })),
    });
    return this.push.sendToUsers(ids, { title: input.title, body: input.body, url: input.url, tag: input.tag, kind: input.kind });
  }

  /** Últimas alertas; con `after`, solo las posteriores (la app de escritorio sondea así). */
  async list(userId: string, after?: Date, limit = 30) {
    const [items, unread] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId, ...(after ? { createdAt: { gt: after } } : {}) },
        select: SELECT,
        orderBy: { createdAt: 'desc' },
        take: Math.min(Math.max(limit, 1), 100),
      }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { items, unread };
  }

  async markRead(userId: string, ids?: string[]) {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId, readAt: null, ...(ids?.length ? { id: { in: ids } } : {}) },
      data: { readAt: new Date() },
    });
    return { marked: count };
  }

  getPreferences(userId: string) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { timezone: true, digestHour: true },
    });
  }

  updatePreferences(userId: string, data: { timezone?: string; digestHour?: number | null }) {
    return this.prisma.user.update({
      where: { id: userId },
      data,
      select: { timezone: true, digestHour: true },
    });
  }
}
