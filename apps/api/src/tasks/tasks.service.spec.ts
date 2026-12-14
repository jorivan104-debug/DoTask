import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TasksService } from './tasks.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';

const LIST = 'list-a';
const WS = 'ws-a';

describe('TasksService', () => {
  const prisma = {
    task: {
      findFirst: jest.fn(),
      aggregate: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    taskStep: {
      count: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      aggregate: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    taskCategory: { findMany: jest.fn() },
    taskLinkedResource: { findFirst: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
    category: { count: jest.fn() },
    calendarEvent: { findMany: jest.fn(), update: jest.fn(), delete: jest.fn() },
    $transaction: jest.fn(),
  };
  const workspaces = {
    assertListInWorkspace: jest.fn(),
    assertAssignable: jest.fn(),
  };
  const service = new TasksService(
    prisma as unknown as PrismaService,
    workspaces as unknown as WorkspacesService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((arg: unknown) =>
      typeof arg === 'function' ? (arg as (tx: typeof prisma) => unknown)(prisma) : Promise.all(arg as unknown[]),
    );
    prisma.task.aggregate.mockResolvedValue({ _max: { sortOrder: 4 } });
    prisma.task.update.mockImplementation(({ data }) => Promise.resolve({ id: 't-1', listId: LIST, ...data }));
    prisma.task.create.mockImplementation(({ data }) => Promise.resolve({ id: 'nueva', ...data }));
    prisma.taskStep.findMany.mockResolvedValue([]);
    prisma.calendarEvent.findMany.mockResolvedValue([]);
    prisma.taskCategory.findMany.mockResolvedValue([]);
  });

  describe('acceso por espacio de trabajo', () => {
    it('busca la tarea dentro del espacio de la ruta, no solo por id', async () => {
      prisma.task.findFirst.mockResolvedValue(null);
      await expect(service.findInWorkspaceOrFail('t-1', WS)).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.task.findFirst).toHaveBeenCalledWith({
        where: { id: 't-1', deletedAt: null, list: { project: { workspaceId: WS } } },
      });
    });

    it('eliminar manda la tarea a la Papelera (no la borra)', async () => {
      prisma.task.findFirst.mockResolvedValue({ id: 't-1', archiveReason: null });
      await expect(service.remove('t-1', WS, 'u1')).resolves.toEqual({ id: 't-1', trashed: true });
      expect(prisma.task.delete).not.toHaveBeenCalled();
      const { data } = prisma.task.update.mock.calls.at(-1)[0];
      expect(data).toMatchObject({ archiveReason: 'deleted', deletedById: 'u1' });
      expect(data.deletedAt).toBeInstanceOf(Date);
      expect(data.archivedAt).toEqual(data.deletedAt);
    });

    it('una tarea de una lista archivada es de solo lectura', async () => {
      prisma.task.findFirst.mockResolvedValue({ id: 't-1', archiveReason: 'list' });
      await expect(service.findInWorkspaceOrFail('t-1', WS)).rejects.toBeInstanceOf(ConflictException);
    });

    it('no borra una tarea de otro espacio', async () => {
      prisma.task.findFirst.mockResolvedValue(null);
      await expect(service.remove('t-ajena', WS)).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.task.delete).not.toHaveBeenCalled();
    });
  });

  describe('proyectos archivados (solo lectura)', () => {
    it('no deja editar, borrar ni agregar pasos a una tarea archivada', async () => {
      prisma.task.findFirst.mockResolvedValue({ id: 't-1', listId: LIST, archivedAt: new Date(), archiveReason: 'project' });
      await expect(service.update('t-1', WS, { title: 'x' })).rejects.toBeInstanceOf(ConflictException);
      await expect(service.remove('t-1', WS)).rejects.toBeInstanceOf(ConflictException);
      await expect(service.addStep('t-1', WS, 'paso')).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.task.update).not.toHaveBeenCalled();
      expect(prisma.task.delete).not.toHaveBeenCalled();
    });

    it('una tarea archivada o cancelada una a una sí se puede restaurar', async () => {
      prisma.task.findFirst.mockResolvedValue({ id: 't-1', listId: LIST, archivedAt: new Date(), archiveReason: 'cancelled' });
      await expect(service.restore('t-1', WS)).resolves.toEqual({ id: 't-1', archived: false });
      expect(prisma.task.update.mock.calls[0][0].data).toMatchObject({ archivedAt: null, archiveReason: null });
    });

    it('no deja marcar pasos de una tarea archivada', async () => {
      prisma.taskStep.findFirst.mockResolvedValue({ id: 's1', isChecked: false, task: { archiveReason: 'project' } });
      await expect(service.updateStep('t-1', 's1', WS, { isChecked: true })).rejects.toBeInstanceOf(ConflictException);
    });

    it('no crea tareas en listas de proyectos archivados (incluido Claude)', async () => {
      workspaces.assertListInWorkspace.mockRejectedValue(new ConflictException());
      await expect(
        service.create(LIST, WS, { title: 'x', status: 'not_started', importance: 'normal' }, 'claude'),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.task.create).not.toHaveBeenCalled();
    });
  });

  describe('create', () => {
    const input = { title: 'Nueva', status: 'not_started' as const, importance: 'normal' as const };

    it('coloca la tarea al final de la lista y crea sus pasos en orden', async () => {
      const created = await service.create(LIST, WS, { ...input, steps: ['Uno', 'Dos'] });
      expect(created).toMatchObject({
        listId: LIST,
        sortOrder: 5,
        completedAt: null,
        source: 'user',
        recurrence: Prisma.DbNull,
        steps: { create: [{ title: 'Uno', sortOrder: 0 }, { title: 'Dos', sortOrder: 1 }] },
      });
    });

    it('marca el origen cuando la crea Claude', async () => {
      const created = await service.create(LIST, WS, input, 'claude');
      expect(created).toMatchObject({ source: 'claude' });
    });

    it('rechaza asignar a alguien que no es miembro del espacio', async () => {
      workspaces.assertAssignable.mockRejectedValue(new ForbiddenException());
      await expect(service.create(LIST, WS, { ...input, assigneeId: 'extraño' })).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(prisma.task.create).not.toHaveBeenCalled();
    });

    it('rechaza categorías de otro espacio', async () => {
      prisma.category.count.mockResolvedValue(1);
      await expect(
        service.create(LIST, WS, { ...input, categoryIds: ['c-propia', 'c-ajena'] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.category.count).toHaveBeenCalledWith({
        where: { id: { in: ['c-propia', 'c-ajena'] }, workspaceId: WS },
      });
    });
  });

  describe('update', () => {
    const current = {
      id: 't-1',
      listId: LIST,
      status: 'not_started',
      notes: null,
      dueAt: null,
      remindAt: null,
      startAt: null,
      timezone: null,
      recurrence: null,
    };

    beforeEach(() => prisma.task.findFirst.mockResolvedValue(current));

    it('reactiva los avisos push cuando cambian el vencimiento o el recordatorio', async () => {
      prisma.task.findFirst.mockResolvedValue({
        ...current,
        dueAt: new Date('2026-11-20T15:00:00Z'),
        remindAt: new Date('2026-11-20T14:00:00Z'),
      });
      const moved = await service.update('t-1', WS, { dueAt: '2026-11-21T15:00:00Z' });
      expect(moved).toMatchObject({ overdueNotifiedAt: null, reminderSentAt: undefined });

      const same = await service.update('t-1', WS, { dueAt: '2026-11-20T10:00:00-05:00', remindAt: null });
      expect(same).toMatchObject({ overdueNotifiedAt: undefined, reminderSentAt: null });
    });

    it('fija completedAt en el servidor al completar y lo limpia al reabrir', async () => {
      const done = await service.update('t-1', WS, { status: 'completed' });
      expect(done.completedAt).toBeInstanceOf(Date);
      prisma.task.findFirst.mockResolvedValue({ ...current, status: 'completed' });
      const reopened = await service.update('t-1', WS, { status: 'not_started' });
      expect(reopened.completedAt).toBeNull();
    });

    it('no toca completedAt si el estado no cambia', async () => {
      const result = await service.update('t-1', WS, { title: 'Otro' });
      expect(result.completedAt).toBeUndefined();
      expect(result.nextTaskId).toBeNull();
    });

    it('reemplaza las categorías cuando se envían', async () => {
      prisma.category.count.mockResolvedValue(1);
      const result = await service.update('t-1', WS, { categoryIds: ['c1', 'c1'] });
      expect(result).toMatchObject({ categories: { deleteMany: {}, create: [{ categoryId: 'c1' }] } });
    });

    it('impide mover la tarea a una lista de otro espacio', async () => {
      workspaces.assertListInWorkspace.mockRejectedValue(new NotFoundException());
      await expect(service.update('t-1', WS, { listId: 'lista-de-otro-espacio' })).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prisma.task.update).not.toHaveBeenCalled();
    });

    it('al completar una tarea que se repite crea la siguiente con pasos sin marcar', async () => {
      const recurrence = { pattern: { type: 'daily', interval: 1 }, range: { type: 'noEnd' } };
      prisma.task.findFirst.mockResolvedValue({
        ...current,
        recurrence,
        timezone: 'America/Bogota',
        dueAt: new Date('2026-11-20T22:00:00Z'),
      });
      prisma.task.update.mockResolvedValue({
        id: 't-1',
        listId: LIST,
        title: 'Regar plantas',
        notes: null,
        importance: 'high',
        assigneeId: null,
        timezone: 'America/Bogota',
        sortOrder: 3,
      });
      prisma.taskStep.findMany.mockResolvedValue([{ title: 'Balcón', sortOrder: 0, isChecked: true }]);
      prisma.taskCategory.findMany.mockResolvedValue([{ categoryId: 'c1' }]);

      const result = await service.update('t-1', WS, { status: 'completed' });

      expect(prisma.task.update.mock.calls[0][0].data.recurrence).toBe(Prisma.DbNull);
      expect(prisma.task.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          title: 'Regar plantas',
          importance: 'high',
          dueAt: new Date('2026-11-21T22:00:00Z'),
          recurrence,
          steps: { create: [{ title: 'Balcón', sortOrder: 0 }] },
          categories: { create: [{ categoryId: 'c1' }] },
        }),
      });
      expect(result.nextTaskId).toBe('nueva');
    });
  });

  describe('pasos', () => {
    it('agrega el paso al final', async () => {
      prisma.task.findFirst.mockResolvedValue({ id: 't-1' });
      prisma.taskStep.aggregate.mockResolvedValue({ _max: { sortOrder: 1 } });
      await service.addStep('t-1', WS, 'Paso');
      expect(prisma.taskStep.create).toHaveBeenCalledWith({ data: { taskId: 't-1', title: 'Paso', sortOrder: 2 } });
    });

    it('registra cuándo se marcó un paso', async () => {
      prisma.taskStep.findFirst.mockResolvedValue({ id: 's1', isChecked: false, task: { archivedAt: null } });
      await service.updateStep('t-1', 's1', WS, { isChecked: true });
      expect(prisma.taskStep.update.mock.calls[0][0].data.checkedAt).toBeInstanceOf(Date);
    });

    it('no toca pasos de tareas de otro espacio', async () => {
      prisma.taskStep.findFirst.mockResolvedValue(null);
      await expect(service.removeStep('t-1', 's1', WS)).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.taskStep.findFirst).toHaveBeenCalledWith({
        where: { id: 's1', taskId: 't-1', task: { list: { project: { workspaceId: WS } } } },
        include: { task: { select: { archiveReason: true } } },
      });
      expect(prisma.taskStep.delete).not.toHaveBeenCalled();
    });
  });

  describe('recursos vinculados', () => {
    const drive = {
      applicationName: 'Google Drive' as const,
      displayName: 'Presupuesto',
      webUrl: 'https://docs.google.com/spreadsheets/d/abc',
      externalId: 'abc',
    };

    it('no duplica el mismo enlace', async () => {
      prisma.task.findFirst.mockResolvedValue({ id: 't-1' });
      prisma.taskLinkedResource.findFirst.mockResolvedValue({ id: 'r1' });
      await expect(service.addLink('t-1', WS, drive)).resolves.toEqual({ id: 'r1' });
      expect(prisma.taskLinkedResource.create).not.toHaveBeenCalled();
    });

    it('solo borra enlaces de esa tarea', async () => {
      prisma.task.findFirst.mockResolvedValue({ id: 't-1' });
      prisma.taskLinkedResource.deleteMany.mockResolvedValue({ count: 0 });
      await expect(service.removeLink('t-1', 'r-otro', WS)).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.taskLinkedResource.deleteMany).toHaveBeenCalledWith({ where: { id: 'r-otro', taskId: 't-1' } });
    });
  });
  describe('bloques del calendario al completar', () => {
    it('recorta el bloque en curso y borra los futuros', async () => {
      prisma.task.findFirst.mockResolvedValue({ id: 't-1', listId: LIST, status: 'in_progress', recurrence: null });
      const now = Date.now();
      prisma.calendarEvent.findMany.mockResolvedValue([
        { id: 'en-curso', startAt: new Date(now - 30 * 60_000), endAt: new Date(now + 30 * 60_000) },
        { id: 'futuro', startAt: new Date(now + 3600_000), endAt: new Date(now + 7200_000) },
        { id: 'pasado', startAt: new Date(now - 7200_000), endAt: new Date(now - 3600_000) },
      ]);
      await service.update('t-1', WS, { status: 'completed' });
      expect(prisma.calendarEvent.delete).toHaveBeenCalledWith({ where: { id: 'futuro' } });
      expect(prisma.calendarEvent.update).toHaveBeenCalledTimes(1);
      expect(prisma.calendarEvent.update.mock.calls[0][0].where).toEqual({ id: 'en-curso' });
    });

    it('editar sin completar no toca los bloques', async () => {
      prisma.task.findFirst.mockResolvedValue({ id: 't-1', listId: LIST, status: 'in_progress', recurrence: null });
      await service.update('t-1', WS, { title: 'Otro' });
      expect(prisma.calendarEvent.findMany).not.toHaveBeenCalled();
    });
  });

  describe('ordenar arrastrando', () => {
    it('guarda el orden de las tareas de la lista', async () => {
      prisma.task.count.mockResolvedValue(2);
      await service.reorderTasks(LIST, WS, ['b', 'a']);
      expect(workspaces.assertListInWorkspace).toHaveBeenCalledWith(LIST, WS);
      expect(prisma.task.count).toHaveBeenCalledWith({ where: { id: { in: ['b', 'a'] }, listId: LIST, archivedAt: null } });
      expect(prisma.task.update.mock.calls.map((c) => [c[0].where.id, c[0].data.sortOrder])).toEqual([
        ['b', 0],
        ['a', 1],
      ]);
    });

    it('rechaza tareas de otra lista', async () => {
      prisma.task.count.mockResolvedValue(1);
      await expect(service.reorderTasks(LIST, WS, ['a', 'ajena'])).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.task.update).not.toHaveBeenCalled();
    });

    it('guarda el orden de los pasos', async () => {
      prisma.task.findFirst.mockResolvedValue({ id: 't-1', archiveReason: null });
      prisma.taskStep.count.mockResolvedValue(2);
      await service.reorderSteps('t-1', WS, ['s2', 's1']);
      expect(prisma.taskStep.update.mock.calls[0][0]).toEqual({ where: { id: 's2' }, data: { sortOrder: 0 } });
    });
  });
});
