import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import type { WorkspacesService } from '../workspaces/workspaces.service';
import type { CalendarService } from '../calendar/calendar.service';
import { McpCalendarService } from './mcp-calendar.service';

const WS = '11111111-1111-4111-8111-111111111111';
const TASK = '33333333-3333-4333-8333-333333333333';

describe('McpCalendarService', () => {
  const prisma = { user: { findUnique: jest.fn() }, task: { findFirst: jest.fn() }, calendarEvent: { findFirst: jest.fn() } };
  const workspaces = { assertMembership: jest.fn() };
  const calendar = { range: jest.fn(), createEvent: jest.fn(), updateEvent: jest.fn(), scheduleTask: jest.fn(), calendarsFor: jest.fn() };
  const service = new McpCalendarService(
    prisma as unknown as PrismaService,
    workspaces as unknown as WorkspacesService,
    calendar as unknown as CalendarService,
  );
  const event = (start: string, end: string, extra = {}) => ({
    id: 'e',
    calendarId: 'c',
    title: 'Ocupado',
    startAt: new Date(start),
    endAt: new Date(end),
    allDay: false,
    busy: true,
    reminders: [],
    recurrence: null,
    taskId: null,
    task: null,
    source: 'user',
    ...extra,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.user.findUnique.mockResolvedValue({ timezone: 'America/Bogota' });
    calendar.range.mockResolvedValue({ calendars: [], events: [], tasks: [] });
  });

  it('la agenda de hoy usa el día local del usuario', async () => {
    const result = await service.dayAgenda('u1', WS, '2026-12-14');
    expect(workspaces.assertMembership).toHaveBeenCalledWith(WS, 'u1');
    expect(calendar.range).toHaveBeenCalledWith(WS, 'u1', { from: '2026-12-14T05:00:00.000Z', to: '2026-12-15T05:00:00.000Z' });
    expect(result).toMatchObject({ date: '2026-12-14', timezone: 'America/Bogota' });
  });

  it('busca huecos sin contar eventos disponibles ni de todo el día', async () => {
    calendar.range.mockResolvedValue({
      calendars: [],
      tasks: [],
      events: [
        event('2030-01-07T15:00:00Z', '2030-01-07T17:00:00Z'),
        event('2030-01-07T18:00:00Z', '2030-01-07T19:00:00Z', { busy: false }),
        event('2030-01-07T05:00:00Z', '2030-01-08T05:00:00Z', { allDay: true }),
      ],
    });
    const { slots } = await service.findFreeTime('u1', WS, { minutes: 60, fromDay: '2030-01-07' });
    expect(slots).toEqual([
      { day: '2030-01-07', start: '2030-01-07T14:00:00.000Z', end: '2030-01-07T15:00:00.000Z', minutes: 60 },
      { day: '2030-01-07', start: '2030-01-07T17:00:00.000Z', end: '2030-01-07T23:00:00.000Z', minutes: 360 },
    ]);
  });

  it('limita la búsqueda de huecos a 14 días', async () => {
    await expect(service.findFreeTime('u1', WS, { minutes: 30, fromDay: '2030-01-01', toDay: '2030-01-20' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('reservar tiempo sin fin crea un bloque de 1 hora marcado como de Claude', async () => {
    prisma.task.findFirst.mockResolvedValue({ list: { project: { workspaceId: WS } } });
    calendar.scheduleTask.mockResolvedValue(event('2030-01-07T15:00:00Z', '2030-01-07T16:00:00Z', { taskId: TASK, task: { title: 'x', status: 'not_started' } }));
    const result = await service.scheduleTask('u1', TASK, '2030-01-07T15:00:00Z');
    expect(calendar.scheduleTask).toHaveBeenCalledWith(WS, 'u1', TASK, { startAt: '2030-01-07T15:00:00Z', endAt: '2030-01-07T16:00:00.000Z' }, 'claude');
    expect(result.task).toEqual({ id: TASK, title: 'x', status: 'not_started' });
  });

  it('crear un evento va al calendario personal y con la zona del usuario', async () => {
    calendar.calendarsFor.mockResolvedValue([{ id: '44444444-4444-4444-8444-444444444444', ownerUserId: 'u1' }]);
    calendar.createEvent.mockResolvedValue(event('2030-01-07T15:00:00Z', '2030-01-07T16:00:00Z'));
    await service.createEvent('u1', WS, { title: 'Llamada', startAt: '2030-01-07T15:00:00Z', endAt: '2030-01-07T16:00:00Z' });
    const [, , data, source] = calendar.createEvent.mock.calls[0];
    expect(data).toMatchObject({ calendarId: '44444444-4444-4444-8444-444444444444', timezone: 'America/Bogota' });
    expect(source).toBe('claude');
  });
});
