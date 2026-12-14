import type { ConfigService } from '@nestjs/config';
import type { NotificationsService } from '../notifications/notifications.service';
import type { PrismaService } from '../prisma/prisma.service';
import { EventAlertsService, startsIn } from './event-alerts.service';

const NOW = new Date('2026-12-14T14:00:30Z');
const event = {
  id: 'e1',
  title: 'Daily',
  startAt: new Date('2026-12-07T14:00:00Z'),
  endAt: new Date('2026-12-07T14:30:00Z'),
  timezone: 'America/Bogota',
  recurrence: { pattern: { type: 'daily', interval: 1 }, range: { type: 'noEnd' } },
  reminders: [10, 1440],
  calendar: { workspaceId: 'ws', ownerUserId: 'u1', workspace: { members: [{ userId: 'u1' }, { userId: 'u2' }] } },
  exceptions: [] as { originalStart: Date; cancelled: boolean; startAt: Date | null; endAt: Date | null; title: string | null }[],
};

describe('EventAlertsService', () => {
  const prisma = {
    calendarEvent: { findMany: jest.fn() },
    calendarEventNotification: { createMany: jest.fn() },
  };
  const notifications = { notify: jest.fn() };
  const service = new EventAlertsService(
    prisma as unknown as PrismaService,
    notifications as unknown as NotificationsService,
    { get: () => 'test' } as unknown as ConfigService,
  );

  beforeEach(() => jest.resetAllMocks());

  it('encuentra los avisos que ya llegaron, incluidos los de un día antes', () => {
    const due = service.dueAlerts(event, NOW);
    expect(due).toEqual([
      { occurrenceStart: new Date('2026-12-14T14:00:00Z'), minutes: 10, title: 'Daily' },
      { occurrenceStart: new Date('2026-12-15T14:00:00Z'), minutes: 1440, title: 'Daily' },
    ]);
  });

  it('no avisa repeticiones canceladas y usa la hora de las movidas', () => {
    const due = service.dueAlerts(
      {
        ...event,
        reminders: [10],
        exceptions: [
          { originalStart: new Date('2026-12-14T14:00:00Z'), cancelled: true, startAt: null, endAt: null, title: null },
          { originalStart: new Date('2026-12-15T14:00:00Z'), cancelled: false, startAt: new Date('2026-12-14T13:55:00Z'), endAt: new Date('2026-12-14T14:30:00Z'), title: 'Movida' },
        ],
      },
      NOW,
    );
    expect(due).toEqual([{ occurrenceStart: new Date('2026-12-15T14:00:00Z'), minutes: 10, title: 'Movida' }]);
  });

  it('avisa una sola vez y al dueño del calendario personal', async () => {
    prisma.calendarEvent.findMany.mockResolvedValue([{ ...event, reminders: [10] }]);
    prisma.calendarEventNotification.createMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
    await service.sendDue(NOW);
    await service.sendDue(NOW);
    expect(notifications.notify).toHaveBeenCalledTimes(1);
    expect(notifications.notify).toHaveBeenCalledWith(['u1'], expect.objectContaining({ kind: 'event', title: 'Daily', body: 'Empieza en 10 min' }));
  });

  it('en el calendario del espacio avisa a todos los miembros', () => {
    expect(service.recipients({ ...event, calendar: { ...event.calendar, ownerUserId: null } } as never)).toEqual(['u1', 'u2']);
  });

  it('describe cuánto falta', () => {
    expect(startsIn(0)).toBe('Empieza ahora');
    expect(startsIn(10)).toBe('Empieza en 10 min');
    expect(startsIn(90)).toBe('Empieza en 1 h 30 min');
    expect(startsIn(60)).toBe('Empieza en 1 h');
    expect(startsIn(2880)).toBe('Empieza en 2 días');
  });
});
