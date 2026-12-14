import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../prisma/prisma.service';
import type { WorkspacesService } from '../workspaces/workspaces.service';
import { TaskListsService } from '../task-lists/task-lists.service';
import { TrashService } from './trash.service';
import { daysLeft, purgeBefore, reasonOnReturn } from './trash.rules';

const WS = 'ws-a';
const NOW = new Date('2026-12-15T12:00:00Z');

describe('Papelera', () => {
  const prisma = {
    task: { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn() },
    taskList: { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn(), deleteMany: jest.fn() },
    project: { findMany: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const workspaces = { assertMembership: jest.fn() };
  const service = new TrashService(
    prisma as unknown as PrismaService,
    workspaces as unknown as WorkspacesService,
    { get: () => 'test' } as unknown as ConfigService,
  );
  const lists = new TaskListsService(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.resetAllMocks();
    workspaces.assertMembership.mockResolvedValue({ role: 'owner' });
    prisma.$transaction.mockImplementation((arg: unknown) =>
      typeof arg === 'function' ? (arg as (tx: unknown) => unknown)(prisma) : Promise.all(arg as unknown[]),
    );
    for (const m of [prisma.task.deleteMany, prisma.taskList.deleteMany, prisma.project.deleteMany, prisma.task.updateMany]) {
      m.mockResolvedValue({ count: 1 });
    }
  });

  describe('reglas', () => {
    it('cuenta los días que quedan de los 30', () => {
      expect(daysLeft(new Date('2026-12-15T12:00:00Z'), NOW)).toBe(30);
      expect(daysLeft(new Date('2026-11-15T13:00:00Z'), NOW)).toBe(1);
      expect(daysLeft(new Date('2026-10-01T00:00:00Z'), NOW)).toBe(0);
      expect(purgeBefore(NOW)).toEqual(new Date('2026-11-15T12:00:00Z'));
    });

    it('una tarea vuelve archivada si su proyecto o su lista siguen archivados', () => {
      expect(reasonOnReturn({ archivedAt: null, project: { archivedAt: null } })).toBeNull();
      expect(reasonOnReturn({ archivedAt: NOW, project: { archivedAt: null } })).toBe('list');
      expect(reasonOnReturn({ archivedAt: NOW, project: { archivedAt: NOW } })).toBe('project');
    });
  });

  it('muestra lo eliminado, sin lo que vuelve con su lista o proyecto', async () => {
    prisma.project.findMany.mockResolvedValue([]);
    prisma.taskList.findMany.mockResolvedValue([]);
    prisma.task.findMany.mockResolvedValue([{ id: 't1', title: 'X', deletedAt: new Date('2026-12-10T12:00:00Z') }]);
    const result = await service.list(WS, 'u1', NOW);
    expect(prisma.task.findMany.mock.calls[0][0].where).toEqual({
      deletedAt: { not: null },
      list: { deletedAt: null, project: { workspaceId: WS, deletedAt: null } },
    });
    expect(result.tasks[0]).toMatchObject({ id: 't1', daysLeft: 25 });
    expect(result.canDeleteProjects).toBe(true);
  });

  it('restaurar una tarea la devuelve activa, o archivada con su lista', async () => {
    prisma.task.findFirst.mockResolvedValue({ id: 't1', list: { archivedAt: null, deletedAt: null, project: { archivedAt: null, deletedAt: null } } });
    await service.restore(WS, 'u1', 'task', 't1');
    expect(prisma.task.update.mock.calls[0][0].data).toEqual({ deletedAt: null, deletedById: null, archiveReason: null, archivedAt: null });

    prisma.task.findFirst.mockResolvedValue({ id: 't1', list: { archivedAt: NOW, deletedAt: null, project: { archivedAt: null, deletedAt: null } } });
    await expect(service.restore(WS, 'u1', 'task', 't1')).resolves.toMatchObject({ archivedWith: 'list' });
  });

  it('no restaura una tarea cuya lista también está en la Papelera', async () => {
    prisma.task.findFirst.mockResolvedValue({ id: 't1', list: { archivedAt: null, deletedAt: NOW, project: { archivedAt: null, deletedAt: null } } });
    await expect(service.restore(WS, 'u1', 'task', 't1')).rejects.toBeInstanceOf(ConflictException);
  });

  it('restaurar una lista devuelve sus tareas', async () => {
    prisma.taskList.findFirst.mockResolvedValue({ id: 'l1', archivedAt: null, project: { archivedAt: null, deletedAt: null } });
    await service.restore(WS, 'u1', 'list', 'l1');
    expect(prisma.task.updateMany).toHaveBeenCalledWith({ where: { listId: 'l1', archiveReason: 'list' }, data: { archivedAt: null, archiveReason: null } });
  });

  it('solo el dueño elimina proyectos definitivamente; vaciar deja los proyectos a los demás', async () => {
    workspaces.assertMembership.mockResolvedValue({ role: 'member' });
    await expect(service.purge(WS, 'u2', 'project', 'p1')).rejects.toBeInstanceOf(ForbiddenException);
    const result = await service.empty(WS, 'u2');
    expect(prisma.project.deleteMany).not.toHaveBeenCalled();
    expect(result).toMatchObject({ tasks: 1, lists: 1, projects: 0, keptProjects: true });
  });

  it('eliminar definitivamente solo toca lo que está en la Papelera', async () => {
    prisma.task.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.purge(WS, 'u1', 'task', 't-activa')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.task.deleteMany.mock.calls[0][0].where).toMatchObject({ deletedAt: { not: null } });
  });

  it('purga lo que lleva más de 30 días', async () => {
    await service.purgeExpired(NOW);
    const cutoff = { deletedAt: { lt: new Date('2026-11-15T12:00:00Z') } };
    expect(prisma.task.deleteMany).toHaveBeenCalledWith({ where: cutoff });
    expect(prisma.taskList.deleteMany).toHaveBeenCalledWith({ where: cutoff });
    expect(prisma.project.deleteMany).toHaveBeenCalledWith({ where: cutoff });
  });

  describe('listas', () => {
    it('archivar una lista archiva sus tareas con el motivo «list»', async () => {
      prisma.taskList.findFirst.mockResolvedValue({ id: 'l1' });
      prisma.taskList.update.mockResolvedValue({ id: 'l1' });
      await expect(lists.archive('l1', 'p1', 'u1')).resolves.toMatchObject({ archivedTasks: 1 });
      expect(prisma.task.updateMany.mock.calls[0][0]).toMatchObject({ where: { listId: 'l1', archivedAt: null }, data: { archiveReason: 'list' } });
      expect(prisma.taskList.update.mock.calls[0][0].data).toMatchObject({ archivedById: 'u1' });
    });

    it('eliminar una lista la manda a la Papelera con sus tareas', async () => {
      prisma.taskList.findFirst.mockResolvedValue({ id: 'l1' });
      await expect(lists.remove('l1', 'p1', 'u1')).resolves.toMatchObject({ trashed: true });
      expect(prisma.taskList.update.mock.calls[0][0].data).toMatchObject({ deletedById: 'u1' });
      expect(prisma.taskList.deleteMany).not.toHaveBeenCalled();
    });

    it('restaurar una lista que no está archivada da conflicto', async () => {
      prisma.taskList.findFirst.mockResolvedValue({ id: 'l1', archivedAt: null });
      await expect(lists.restore('l1', 'p1')).rejects.toBeInstanceOf(ConflictException);
    });
  });
});
