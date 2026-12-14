import { ConflictException } from '@nestjs/common';
import { ProjectsService } from './projects.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';

const WS = 'ws-a';
const active = { id: 'p1', workspaceId: WS, name: 'Web', archivedAt: null };
const archived = { ...active, archivedAt: new Date('2026-12-01T00:00:00Z') };

describe('ProjectsService — archivar', () => {
  const prisma = {
    project: { findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn(), delete: jest.fn() },
    task: { updateMany: jest.fn(), count: jest.fn() },
    taskList: { count: jest.fn() },
    $transaction: jest.fn(),
  };
  const workspaces = { ensureDefaultHierarchy: jest.fn() };
  const service = new ProjectsService(prisma as unknown as PrismaService, workspaces as unknown as WorkspacesService);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
    prisma.task.updateMany.mockResolvedValue({ count: 7 });
    prisma.project.update.mockImplementation(({ data }) => Promise.resolve({ ...active, ...data }));
  });

  it('archiva el proyecto y marca sus tareas como archivadas (no completadas)', async () => {
    prisma.project.findFirst.mockResolvedValue(active);
    const result = await service.archive('p1', WS, 'u1');
    const [{ where, data }] = prisma.task.updateMany.mock.calls[0];
    expect(where).toEqual({ list: { projectId: 'p1' }, archivedAt: null });
    expect(Object.keys(data)).toEqual(['archivedAt', 'archiveReason']); // el estado de cada tarea no cambia
    expect(data.archiveReason).toBe('project');
    expect(prisma.project.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { archivedAt: data.archivedAt, archivedById: 'u1' },
    });
    expect(result.archivedTasks).toBe(7);
  });

  it('no archiva dos veces', async () => {
    prisma.project.findFirst.mockResolvedValue(archived);
    await expect(service.archive('p1', WS, 'u1')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.task.updateMany).not.toHaveBeenCalled();
  });

  it('reactivar devuelve el proyecto y sus tareas tal como estaban', async () => {
    prisma.project.findFirst.mockResolvedValue(archived);
    const result = await service.restore('p1', WS);
    expect(prisma.task.updateMany).toHaveBeenCalledWith({
      // Solo vuelven las que se archivaron con el proyecto, no las archivadas o canceladas antes.
      where: { list: { projectId: 'p1' }, archiveReason: 'project' },
      data: { archivedAt: null, archiveReason: null },
    });
    expect(prisma.project.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { archivedAt: null, archivedById: null },
    });
    expect(result.restoredTasks).toBe(7);
  });

  it('no deja editar un proyecto archivado', async () => {
    prisma.project.findFirst.mockResolvedValue(archived);
    await expect(service.update('p1', WS, { name: 'Otro' })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.project.update).not.toHaveBeenCalled();
  });

  it('por seguridad solo se puede eliminar un proyecto ya archivado', async () => {
    prisma.project.findFirst.mockResolvedValue(active);
    await expect(service.remove('p1', WS)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.project.delete).not.toHaveBeenCalled();
    prisma.project.findFirst.mockResolvedValue({ ...archived, _count: { taskLists: 2 } });
    prisma.task.count.mockResolvedValueOnce(7).mockResolvedValueOnce(4);
    await expect(service.remove('p1', WS, 'u1')).resolves.toMatchObject({ deleted: true, trashed: true, lists: 2, tasks: 7, openTasks: 3 });
    // Va a la Papelera: no se borra todavía.
    expect(prisma.project.delete).not.toHaveBeenCalled();
    expect(prisma.project.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { deletedAt: expect.any(Date), deletedById: 'u1' } });
  });

  it('lista activos por defecto y archivados con sus conteos', async () => {
    prisma.project.findMany.mockResolvedValue([
      { ...archived, archivedBy: null, taskLists: [{ _count: { tasks: 2 } }, { _count: { tasks: 3 } }] },
    ]);
    const list = await service.findByWorkspace(WS, true);
    expect(prisma.project.findMany.mock.calls[0][0].where).toEqual({ workspaceId: WS, archivedAt: { not: null }, deletedAt: null });
    expect(list[0]).toMatchObject({ listCount: 2, taskCount: 5 });
    await service.findByWorkspace(WS);
    expect(prisma.project.findMany.mock.calls[1][0].where).toEqual({ workspaceId: WS, archivedAt: null });
  });
});
