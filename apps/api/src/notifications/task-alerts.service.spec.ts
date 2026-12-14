import { ConfigService } from '@nestjs/config';
import { TaskAlertsService } from './task-alerts.service';
import { PushService } from './push.service';
import { NotificationsService } from './notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { toDbDay } from '../tasks/task-view';

const NOW = new Date('2026-11-20T15:00:00Z');

const task = (id: string, assigneeId: string | null = null) => ({
  id,
  title: `Tarea ${id}`,
  assigneeId,
  list: {
    id: 'l1',
    name: 'Tareas',
    project: {
      id: 'p1',
      workspaceId: 'w1',
      workspace: { members: [{ userId: 'u1' }, { userId: 'u2' }] },
    },
  },
});

describe('TaskAlertsService', () => {
  const prisma = {
    task: { findMany: jest.fn(), updateMany: jest.fn() },
    user: { findMany: jest.fn(), updateMany: jest.fn() },
  };
  const push = { isConfigured: true };
  const notifications = { notify: jest.fn() };
  const config = { get: jest.fn() };
  const service = new TaskAlertsService(
    prisma as unknown as PrismaService,
    push as unknown as PushService,
    notifications as unknown as NotificationsService,
    config as unknown as ConfigService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.task.findMany.mockResolvedValue([]);
    prisma.task.updateMany.mockResolvedValue({ count: 1 });
    prisma.user.findMany.mockResolvedValue([]);
    prisma.user.updateMany.mockResolvedValue({ count: 1 });
  });

  it('busca recordatorios de la última hora aún no enviados de tareas abiertas y no archivadas', async () => {
    await service.sendReminders(NOW);
    expect(prisma.task.findMany.mock.calls[0][0].where).toEqual({
      status: { not: 'completed' },
      archivedAt: null,
      list: { project: { archivedAt: null } },
      reminderSentAt: null,
      remindAt: { lte: NOW, gte: new Date('2026-11-20T14:00:00Z') },
    });
  });

  it('no avisa vencimientos de tareas archivadas ni de proyectos archivados', async () => {
    await service.sendOverdue(NOW);
    const where = prisma.task.findMany.mock.calls[0][0].where;
    expect(where.archivedAt).toBeNull();
    expect(where.list).toEqual({ project: { archivedAt: null } });
  });

  it('avisa una tarea vencida al responsable, en su bandeja y por push', async () => {
    prisma.task.findMany.mockResolvedValue([task('t1', 'u9')]);
    await service.sendOverdue(NOW);
    expect(prisma.task.updateMany).toHaveBeenCalledWith({
      where: { id: 't1', overdueNotifiedAt: null },
      data: { overdueNotifiedAt: NOW },
    });
    expect(notifications.notify).toHaveBeenCalledWith(['u9'], {
      kind: 'overdue',
      taskId: 't1',
      title: 'Tarea vencida',
      body: 'Tarea t1 · Tareas',
      url: '/workspaces/w1/l/l1?tarea=t1',
      tag: 'overdue-t1',
    });
  });

  it('sin responsable avisa a los miembros del espacio', async () => {
    prisma.task.findMany.mockResolvedValue([task('t1')]);
    await service.sendReminders(NOW);
    expect(notifications.notify).toHaveBeenCalledWith(['u1', 'u2'], expect.objectContaining({ kind: 'reminder' }));
  });

  it('no envía si otra réplica ya reclamó el aviso', async () => {
    prisma.task.findMany.mockResolvedValue([task('t1')]);
    prisma.task.updateMany.mockResolvedValue({ count: 0 });
    await service.sendOverdue(NOW);
    expect(notifications.notify).not.toHaveBeenCalled();
  });

  describe('resumen de la mañana', () => {
    // 2026-11-20 07:30 en Bogotá (UTC-5)
    const MORNING = new Date('2026-11-20T12:30:00Z');
    const user = { id: 'u1', timezone: 'America/Bogota', digestHour: 7, lastDigestDay: null };

    it('a las 7:00 locales resume las tareas de hoy y las vencidas', async () => {
      prisma.user.findMany.mockResolvedValue([user]);
      prisma.task.findMany.mockResolvedValue([
        { title: 'Pagar dominio', dueAt: new Date('2026-11-18T22:00:00Z'), list: { project: { workspaceId: 'w1' } } },
        { title: 'Informe', dueAt: new Date('2026-11-20T22:00:00Z'), list: { project: { workspaceId: 'w1' } } },
        { title: 'Llamar', dueAt: null, list: { project: { workspaceId: 'w1' } } },
      ]);
      await service.sendDigests(MORNING);

      expect(prisma.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'u1', OR: [{ lastDigestDay: null }, { lastDigestDay: { lt: toDbDay('2026-11-20') } }] },
        data: { lastDigestDay: toDbDay('2026-11-20') },
      });
      // Hoy termina a medianoche de Bogotá.
      const where = prisma.task.findMany.mock.calls[0][0].where;
      expect(where.AND[0].OR[0]).toEqual({ dueAt: { lt: new Date('2026-11-21T05:00:00Z') } });
      expect(notifications.notify).toHaveBeenCalledWith(['u1'], {
        kind: 'digest',
        title: 'Buenos días: tu día en DoTask',
        body: 'Tienes 2 tareas para hoy y 1 vencida: Pagar dominio, Informe, Llamar',
        url: '/workspaces/w1/mi-dia',
        tag: 'digest-2026-11-20',
      });
    });

    it('antes de la hora elegida no envía nada', async () => {
      prisma.user.findMany.mockResolvedValue([{ ...user, digestHour: 8 }]);
      await service.sendDigests(MORNING);
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
    });

    it('solo una vez por día', async () => {
      prisma.user.findMany.mockResolvedValue([{ ...user, lastDigestDay: toDbDay('2026-11-20') }]);
      await service.sendDigests(MORNING);
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    it('sin tareas pendientes no molesta', async () => {
      prisma.user.findMany.mockResolvedValue([user]);
      await service.sendDigests(MORNING);
      expect(notifications.notify).not.toHaveBeenCalled();
    });
  });

  it('no arranca el temporizador en pruebas', () => {
    config.get.mockImplementation((key: string) => (key === 'NODE_ENV' ? 'test' : undefined));
    const spy = jest.spyOn(global, 'setInterval');
    service.onModuleInit();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
