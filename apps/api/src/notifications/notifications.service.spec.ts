import { NotificationsService } from './notifications.service';
import { PushService } from './push.service';
import { PrismaService } from '../prisma/prisma.service';

describe('NotificationsService', () => {
  const prisma = {
    notification: { createMany: jest.fn(), findMany: jest.fn(), count: jest.fn(), updateMany: jest.fn() },
  };
  const push = { sendToUsers: jest.fn().mockResolvedValue(2) };
  const service = new NotificationsService(prisma as unknown as PrismaService, push as unknown as PushService);

  beforeEach(() => jest.clearAllMocks());

  it('guarda la alerta en la bandeja de cada usuario y la envía por push', async () => {
    await service.notify(['u1', 'u1', 'u2'], { kind: 'reminder', title: 'T', body: 'B', url: '/x', taskId: 't1', tag: 'r' });
    expect(prisma.notification.createMany.mock.calls[0][0].data).toHaveLength(2);
    expect(push.sendToUsers).toHaveBeenCalledWith(['u1', 'u2'], { title: 'T', body: 'B', url: '/x', tag: 'r', kind: 'reminder' });
  });

  it('solo marca como leídas las alertas del propio usuario', async () => {
    prisma.notification.updateMany.mockResolvedValue({ count: 1 });
    await service.markRead('u1', ['n1']);
    expect(prisma.notification.updateMany.mock.calls[0][0].where).toEqual({ userId: 'u1', readAt: null, id: { in: ['n1'] } });
  });
});
