import { NotFoundException } from '@nestjs/common';
import { archiveTaskSchema } from '@dotask/shared';
import { SmartListsService } from './smart-lists.service';
import { TasksService } from '../tasks/tasks.service';
import { ProjectsService } from '../projects/projects.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { ZodValidationPipe } from '../common/zod-validation.pipe';

/** Archivar y cancelar: lo archivado desaparece de las vistas y se consulta en «Archivo». */
const WS = 'ws-a';
const USER = 'user-a';
const CTX = { day: '2026-11-25', dayStart: '2026-11-25T05:00:00.000Z', dayEnd: '2026-11-26T05:00:00.000Z' };
const ACTIVE = { archivedAt: null, list: { project: { archivedAt: null, workspaceId: WS } } };

const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Tarea ${id}`,
  notes: null,
  status: 'not_started',
  importance: 'normal',
  startAt: null,
  dueAt: null,
  remindAt: null,
  recurrence: null,
  completedAt: null,
  archivedAt: null,
  archiveReason: null,
  createdAt: new Date('2026-11-01T00:00:00Z'),
  assignee: null,
  myDayEntries: [],
  steps: [],
  categories: [],
  _count: { linkedResources: 0 },
  list: { id: 'l1', name: 'Tareas', project: { id: 'p1', name: 'Mi Proyecto' } },
  ...extra,
});

describe('Archivo', () => {
  const prisma = {
    task: { findMany: jest.fn(), findFirst: jest.fn(), count: jest.fn(), update: jest.fn(), delete: jest.fn() },
    project: { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    taskList: { findFirst: jest.fn() },
  };
  const smart = new SmartListsService(prisma as unknown as PrismaService);
  const workspaces = { ensureDefaultHierarchy: jest.fn() };
  const tasks = new TasksService(prisma as unknown as PrismaService, workspaces as unknown as WorkspacesService);
  const projects = new ProjectsService(prisma as unknown as PrismaService, workspaces as unknown as WorkspacesService);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.task.findMany.mockResolvedValue([]);
    prisma.project.findMany.mockResolvedValue([]);
    prisma.task.count.mockResolvedValue(0);
    prisma.task.update.mockResolvedValue({});
    prisma.project.update.mockImplementation(({ data }) => Promise.resolve({ id: 'p1', ...data }));
  });

  describe('vistas de trabajo', () => {
    it.each(['my-day', 'important', 'planned', 'assigned', 'all'] as const)(
      'la lista inteligente «%s» excluye tareas archivadas y de proyectos archivados',
      async (kind) => {
        await smart.list(kind, WS, USER, CTX);
        expect(prisma.task.findMany.mock.calls[0][0].where).toMatchObject(ACTIVE);
      },
    );

    it('los contadores de la barra lateral no cuentan lo archivado', async () => {
      await smart.counts(WS, USER, CTX);
      for (const [args] of prisma.task.count.mock.calls) expect(args.where).toMatchObject(ACTIVE);
    });

    it('las sugerencias de Mi día no proponen tareas archivadas', async () => {
      await smart.suggestions(WS, USER, CTX);
      for (const [args] of prisma.task.findMany.mock.calls) expect(args.where).toMatchObject(ACTIVE);
    });

    it('una lista no muestra sus tareas archivadas', async () => {
      prisma.taskList.findFirst.mockResolvedValue({ id: 'l1', name: 'Tareas', project: { id: 'p1', name: 'P' } });
      await smart.listTasks(WS, 'l1', USER, CTX);
      expect(prisma.task.findMany.mock.calls[0][0].where).toEqual({ listId: 'l1', archivedAt: null });
    });

    it('la barra lateral oculta los proyectos archivados y no cuenta tareas archivadas', async () => {
      await smart.navigation(WS);
      const args = prisma.project.findMany.mock.calls[0][0];
      expect(args.where).toEqual({ workspaceId: WS, archivedAt: null });
      expect(args.select.taskLists.select._count.select.tasks.where).toMatchObject({ archivedAt: null });
    });

    it('la lista de proyectos excluye los archivados', async () => {
      await projects.findByWorkspace(WS);
      expect(prisma.project.findMany.mock.calls[0][0].where).toEqual({ workspaceId: WS, archivedAt: null });
    });
  });

  describe('consulta del archivo', () => {
    it('devuelve proyectos archivados con su tamaño y tareas archivadas con el motivo', async () => {
      prisma.project.findMany.mockResolvedValue([
        {
          id: 'p9',
          name: 'Viejo',
          description: null,
          archivedAt: new Date('2026-11-24T00:00:00Z'),
          taskLists: [{ _count: { tasks: 3 } }, { _count: { tasks: 2 } }],
          _count: { taskLists: 2 },
        },
      ]);
      prisma.task.findMany.mockResolvedValue([
        row('t1', { archivedAt: new Date('2026-11-24T10:00:00Z'), archiveReason: 'cancelled' }),
      ]);

      const result = await smart.archive(WS, USER, CTX);

      expect(prisma.project.findMany.mock.calls[0][0].where).toEqual({ workspaceId: WS, archivedAt: { not: null } });
      expect(prisma.task.findMany.mock.calls[0][0].where).toEqual({
        archivedAt: { not: null },
        list: { project: { workspaceId: WS } },
      });
      expect(result.projects).toEqual([
        expect.objectContaining({ id: 'p9', name: 'Viejo', listCount: 2, taskCount: 5 }),
      ]);
      expect(result.tasks[0]).toMatchObject({ id: 't1', archiveReason: 'cancelled' });
    });
  });

  describe('tareas', () => {
    it('archiva y cancela guardando fecha y motivo', async () => {
      prisma.task.findFirst.mockResolvedValue({ id: 't1' });
      await tasks.archive('t1', WS, 'cancelled');
      expect(prisma.task.findFirst).toHaveBeenCalledWith({ where: { id: 't1', list: { project: { workspaceId: WS } } } });
      const { data } = prisma.task.update.mock.calls[0][0];
      expect(data.archivedAt).toBeInstanceOf(Date);
      expect(data.archiveReason).toBe('cancelled');
    });

    it('restaura limpiando fecha y motivo', async () => {
      prisma.task.findFirst.mockResolvedValue({ id: 't1' });
      await tasks.restore('t1', WS);
      expect(prisma.task.update.mock.calls[0][0].data).toMatchObject({ archivedAt: null, archiveReason: null });
    });

    it('no archiva tareas de otro espacio', async () => {
      prisma.task.findFirst.mockResolvedValue(null);
      await expect(tasks.archive('t-ajena', WS, 'archived')).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.task.update).not.toHaveBeenCalled();
    });

    it('el motivo por defecto es «archived» y solo admite archived/cancelled', () => {
      const pipe = new ZodValidationPipe(archiveTaskSchema);
      expect(pipe.transform({})).toEqual({ reason: 'archived' });
      expect(pipe.transform({ reason: 'cancelled' })).toEqual({ reason: 'cancelled' });
      expect(() => pipe.transform({ reason: 'borrada' })).toThrow();
    });
  });

  describe('proyectos', () => {
    it('archiva y restaura un proyecto del espacio', async () => {
      prisma.project.findFirst.mockResolvedValue({ id: 'p1' });
      const archived = await projects.archive('p1', WS);
      expect(archived.archivedAt).toBeInstanceOf(Date);
      const restored = await projects.restore('p1', WS);
      expect(restored.archivedAt).toBeNull();
    });

    it('no archiva proyectos de otro espacio', async () => {
      prisma.project.findFirst.mockResolvedValue(null);
      await expect(projects.archive('p-ajeno', WS)).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.project.update).not.toHaveBeenCalled();
    });
  });
});
