import { BadRequestException, NotFoundException } from '@nestjs/common';
import { calendarRangeSchema, createCalendarEventSchema } from '@dotask/shared';
import type { PrismaService } from '../prisma/prisma.service';
import { CalendarService } from './calendar.service';

const WS = 'ws-a';
const ME = 'u1';
const personal = { id: '11111111-1111-4111-8111-111111111111', name: 'Mi calendario', color: 'blue', ownerUserId: ME, source: 'dotask' };
const shared = { id: 'cal-ws', name: 'Equipo', color: 'green', ownerUserId: null, source: 'dotask' };

describe('CalendarService', () => {
  const prisma = {
    calendar: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), createMany: jest.fn() },
    calendarEvent: { findMany: jest.fn(), findFirst: jest.fn(), findUniqueOrThrow: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
    calendarEventException: { upsert: jest.fn(), deleteMany: jest.fn() },
    $transaction: jest.fn(),
    task: { findMany: jest.fn(), findFirst: jest.fn() },
    workspace: { findUnique: jest.fn() },
  };
  const service = new CalendarService(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.calendar.findMany.mockResolvedValue([personal, shared]);
    prisma.calendarEvent.findMany.mockResolvedValue([]);
    prisma.task.findMany.mockResolvedValue([]);
    prisma.calendarEvent.create.mockImplementation(({ data }) => Promise.resolve({ id: 'e1', ...data }));
    prisma.$transaction.mockImplementation((arg: unknown) =>
      typeof arg === 'function' ? (arg as (tx: unknown) => unknown)(prisma) : Promise.all(arg as unknown[]),
    );
  });

  describe('calendarios', () => {
    it('la primera vez crea «Mi calendario» y el del espacio', async () => {
      prisma.calendar.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([personal, shared]);
      prisma.workspace.findUnique.mockResolvedValue({ name: 'Equipo' });
      const result = await service.calendarsFor(WS, ME);
      expect(prisma.calendar.createMany).toHaveBeenCalledWith({
        data: [
          { workspaceId: WS, ownerUserId: ME, name: 'Mi calendario', color: 'blue' },
          { workspaceId: WS, ownerUserId: null, name: 'Equipo', color: 'green' },
        ],
      });
      expect(result.map((c) => c.personal)).toEqual([true, false]);
    });

    it('solo muestra el del espacio y los propios', async () => {
      await service.calendarsFor(WS, ME);
      expect(prisma.calendar.findMany.mock.calls[0][0].where).toEqual({
        workspaceId: WS,
        OR: [{ ownerUserId: null }, { ownerUserId: ME }],
      });
      expect(prisma.calendar.createMany).not.toHaveBeenCalled();
    });
  });

  describe('rango', () => {
    it('trae los eventos que se cruzan con el rango y las tareas que vencen en él', async () => {
      const range = { from: '2026-12-14T05:00:00Z', to: '2026-12-21T05:00:00Z' };
      await service.range(WS, ME, range);
      const where = prisma.calendarEvent.findMany.mock.calls[0][0].where;
      expect(where.calendarId).toEqual({ in: ['11111111-1111-4111-8111-111111111111', 'cal-ws'] });
      expect(where.startAt).toEqual({ lt: new Date(range.to) });
      expect(where.AND[0].OR[0]).toEqual({ endAt: { gt: new Date(range.from) } });
      const taskWhere = prisma.task.findMany.mock.calls[0][0].where;
      expect(taskWhere.archivedAt).toBeNull();
      expect(taskWhere.dueAt).toEqual({ gte: new Date(range.from), lt: new Date(range.to) });
    });

    it('rechaza rangos vacíos o de más de 62 días', () => {
      expect(calendarRangeSchema.safeParse({ from: '2026-12-14T00:00:00Z', to: '2026-12-14T00:00:00Z' }).success).toBe(false);
      expect(calendarRangeSchema.safeParse({ from: '2026-01-01T00:00:00Z', to: '2026-04-01T00:00:00Z' }).success).toBe(false);
    });
  });

  describe('eventos', () => {
    const input = createCalendarEventSchema.parse({
      calendarId: '11111111-1111-4111-8111-111111111111',
      title: 'Reunión con cliente',
      startAt: '2026-12-14T14:00:00Z',
      endAt: '2026-12-14T15:00:00Z',
    });

    it('crea un evento en un calendario propio', async () => {
      prisma.calendar.findFirst.mockResolvedValue(personal);
      await service.createEvent(WS, ME, input);
      const { data } = prisma.calendarEvent.create.mock.calls[0][0];
      expect(data).toMatchObject({ calendarId: '11111111-1111-4111-8111-111111111111', title: 'Reunión con cliente', createdById: ME, source: 'user', busy: true });
      expect(data.startAt).toEqual(new Date('2026-12-14T14:00:00Z'));
    });

    it('no escribe en el calendario personal de otra persona', async () => {
      prisma.calendar.findFirst.mockResolvedValue({ id: '22222222-2222-4222-8222-222222222222', ownerUserId: 'u2' });
      await expect(service.createEvent(WS, ME, { ...input, calendarId: '22222222-2222-4222-8222-222222222222' })).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.calendarEvent.create).not.toHaveBeenCalled();
    });

    it('el fin debe ser posterior al inicio, también al mover', async () => {
      expect(createCalendarEventSchema.safeParse({ ...input, endAt: input.startAt }).success).toBe(false);
      prisma.calendarEvent.findFirst.mockResolvedValue({
        id: 'e1',
        calendarId: '11111111-1111-4111-8111-111111111111',
        startAt: new Date('2026-12-14T14:00:00Z'),
        endAt: new Date('2026-12-14T15:00:00Z'),
      });
      await expect(service.updateEvent(WS, ME, 'e1', { startAt: '2026-12-14T16:00:00Z' })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('mover y estirar actualiza inicio y fin', async () => {
      prisma.calendarEvent.findFirst.mockResolvedValue({
        id: 'e1',
        calendarId: '11111111-1111-4111-8111-111111111111',
        startAt: new Date('2026-12-14T14:00:00Z'),
        endAt: new Date('2026-12-14T15:00:00Z'),
      });
      await service.updateEvent(WS, ME, 'e1', { startAt: '2026-12-15T09:00:00Z', endAt: '2026-12-15T11:00:00Z' });
      const { data } = prisma.calendarEvent.update.mock.calls[0][0];
      expect(data.startAt).toEqual(new Date('2026-12-15T09:00:00Z'));
      expect(data.endAt).toEqual(new Date('2026-12-15T11:00:00Z'));
    });

    it('no borra eventos que no ve', async () => {
      prisma.calendarEvent.findFirst.mockResolvedValue(null);
      await expect(service.removeEvent(WS, ME, 'ajeno')).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.calendarEvent.delete).not.toHaveBeenCalled();
    });
  });

  describe('eventos que se repiten', () => {
    const series = {
      id: 'e1',
      calendarId: '11111111-1111-4111-8111-111111111111',
      title: 'Daily',
      description: null,
      location: null,
      startAt: new Date('2026-12-07T14:00:00Z'),
      endAt: new Date('2026-12-07T14:30:00Z'),
      allDay: false,
      timezone: 'America/Bogota',
      recurrence: { pattern: { type: 'daily', interval: 1 }, range: { type: 'noEnd' } },
      color: null,
      busy: true,
      reminders: [10],
      taskId: null,
      exceptions: [] as unknown[],
    };

    it('el rango devuelve cada repetición con su inicio original', async () => {
      prisma.calendarEvent.findMany.mockResolvedValue([{ ...series, task: null, originalEndAt: null, source: 'user' }]);
      const { events } = await service.range(WS, ME, { from: '2026-12-14T05:00:00Z', to: '2026-12-16T05:00:00Z' });
      expect(events.map((e) => e.startAt.toISOString())).toEqual(['2026-12-14T14:00:00.000Z', '2026-12-15T14:00:00.000Z']);
      expect(events[0]).toMatchObject({ id: 'e1', recurring: true, occurrenceStart: new Date('2026-12-14T14:00:00Z') });
      expect(events[0]).not.toHaveProperty('exceptions');
    });

    it('«solo este» guarda una excepción y no toca la serie', async () => {
      prisma.calendarEvent.findFirst.mockResolvedValue(series);
      await service.updateEvent(WS, ME, 'e1', {
        scope: 'this',
        occurrenceStart: '2026-12-15T14:00:00Z',
        startAt: '2026-12-15T16:00:00Z',
        endAt: '2026-12-15T17:00:00Z',
      });
      const call = prisma.calendarEventException.upsert.mock.calls[0][0];
      expect(call.create).toMatchObject({ eventId: 'e1', originalStart: new Date('2026-12-15T14:00:00Z'), startAt: new Date('2026-12-15T16:00:00Z') });
      expect(prisma.calendarEvent.update).not.toHaveBeenCalled();
    });

    it('rechaza una repetición que no existe', async () => {
      prisma.calendarEvent.findFirst.mockResolvedValue(series);
      await expect(
        service.updateEvent(WS, ME, 'e1', { scope: 'this', occurrenceStart: '2026-12-15T15:00:00Z', title: 'x' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('«todos» al mover una repetición corre toda la serie', async () => {
      prisma.calendarEvent.findFirst.mockResolvedValue(series);
      await service.updateEvent(WS, ME, 'e1', {
        scope: 'all',
        occurrenceStart: '2026-12-15T14:00:00Z',
        startAt: '2026-12-15T15:00:00Z',
        endAt: '2026-12-15T15:30:00Z',
      });
      const { data } = prisma.calendarEvent.update.mock.calls[0][0];
      expect(data.startAt).toEqual(new Date('2026-12-07T15:00:00Z'));
      expect(data.endAt).toEqual(new Date('2026-12-07T15:30:00Z'));
      expect(prisma.calendarEventException.deleteMany).toHaveBeenCalledWith({ where: { eventId: 'e1' } });
    });

    it('«este y los siguientes» corta la serie y crea una nueva desde ahí', async () => {
      prisma.calendarEvent.findFirst.mockResolvedValue(series);
      await service.updateEvent(WS, ME, 'e1', { scope: 'following', occurrenceStart: '2026-12-15T14:00:00Z', title: 'Daily nuevo' });
      expect(prisma.calendarEvent.update.mock.calls[0][0].data.recurrence.range).toEqual({ type: 'endDate', endDate: '2026-12-14' });
      const { data } = prisma.calendarEvent.create.mock.calls[0][0];
      expect(data).toMatchObject({ title: 'Daily nuevo', startAt: new Date('2026-12-15T14:00:00Z'), endAt: new Date('2026-12-15T14:30:00Z'), reminders: [10] });
      expect(data.recurrence.range).toEqual({ type: 'noEnd' });
    });

    it('borrar «solo este» cancela esa repetición; «siguientes» desde el inicio borra todo', async () => {
      prisma.calendarEvent.findFirst.mockResolvedValue(series);
      await service.removeEvent(WS, ME, 'e1', { scope: 'this', occurrenceStart: '2026-12-15T14:00:00Z' });
      expect(prisma.calendarEventException.upsert.mock.calls[0][0].create).toMatchObject({ cancelled: true });
      await service.removeEvent(WS, ME, 'e1', { scope: 'following', occurrenceStart: '2026-12-07T14:00:00Z' });
      expect(prisma.calendarEvent.delete).toHaveBeenCalledWith({ where: { id: 'e1' } });
    });

    it('una serie numerada se reparte al partirla', async () => {
      prisma.calendarEvent.findFirst.mockResolvedValue({
        ...series,
        recurrence: { pattern: { type: 'daily', interval: 1 }, range: { type: 'numbered', numberOfOccurrences: 10 } },
      });
      await service.updateEvent(WS, ME, 'e1', { scope: 'following', occurrenceStart: '2026-12-10T14:00:00Z', title: 'x' });
      expect(prisma.calendarEvent.update.mock.calls[0][0].data.recurrence.range).toEqual({ type: 'numbered', numberOfOccurrences: 3 });
      expect(prisma.calendarEvent.create.mock.calls[0][0].data.recurrence.range).toEqual({ type: 'numbered', numberOfOccurrences: 7 });
    });
  });

  describe('reservar tiempo para una tarea', () => {
    it('crea un bloque ligado a la tarea en el calendario personal', async () => {
      prisma.task.findFirst.mockResolvedValue({ id: 't1', title: 'Revisar propuesta' });
      prisma.calendar.findFirst.mockResolvedValue(personal);
      await service.scheduleTask(WS, ME, 't1', { startAt: '2026-12-14T15:00:00Z', endAt: '2026-12-14T16:00:00Z' });
      expect(prisma.calendarEvent.create.mock.calls[0][0].data).toMatchObject({
        calendarId: '11111111-1111-4111-8111-111111111111',
        title: 'Revisar propuesta',
        taskId: 't1',
      });
    });

    it('no reserva tiempo para tareas archivadas o de otro espacio', async () => {
      prisma.task.findFirst.mockResolvedValue(null);
      await expect(
        service.scheduleTask(WS, ME, 't-x', { startAt: '2026-12-14T15:00:00Z', endAt: '2026-12-14T16:00:00Z' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.task.findFirst.mock.calls[0][0].where.archivedAt).toBeNull();
    });
  });
});
