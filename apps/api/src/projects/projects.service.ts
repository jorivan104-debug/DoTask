import { LIVE_LIST } from '../tasks/task-view';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';

export const ARCHIVED_MESSAGE = 'El proyecto está archivado. Reactívalo para hacer cambios.';

@Injectable()
export class ProjectsService {
  constructor(
    private prisma: PrismaService,
    private workspaces: WorkspacesService,
  ) {}

  /** Proyectos activos (por defecto) o archivados del espacio. */
  async findByWorkspace(workspaceId: string, archived = false) {
    if (!archived) await this.workspaces.ensureDefaultHierarchy(workspaceId);
    if (!archived) {
      return this.prisma.project.findMany({
        where: { workspaceId, archivedAt: null },
        orderBy: { sortOrder: 'asc' },
      });
    }
    const projects = await this.prisma.project.findMany({
      where: { workspaceId, archivedAt: { not: null }, deletedAt: null },
      orderBy: { archivedAt: 'desc' },
      include: {
        archivedBy: { select: { id: true, displayName: true } },
        taskLists: { select: { _count: { select: { tasks: { where: { OR: [{ archivedAt: null }, { archiveReason: 'project' }] } } } } } },
      },
    });
    return projects.map(({ taskLists, ...p }) => ({
      ...p,
      listCount: taskLists.length,
      taskCount: taskLists.reduce((n, l) => n + l._count.tasks, 0),
    }));
  }

  async findOneOrFail(id: string, workspaceId: string) {
    const project = await this.prisma.project.findFirst({
      // Los de la Papelera solo se ven y restauran desde la Papelera.
      where: { id, workspaceId, deletedAt: null },
      include: {
        links: { orderBy: { sortOrder: 'asc' } },
        archivedBy: { select: { id: true, displayName: true } },
        // Las listas viajan con el proyecto: la barra lateral no muestra los archivados.
        taskLists: {
          where: LIVE_LIST,
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            name: true,
            _count: { select: { tasks: { where: { status: { not: 'completed' }, archivedAt: null } } } },
          },
        },
      },
    });
    if (!project) throw new NotFoundException('Project not found');
    return project;
  }

  /** Para escrituras: el proyecto debe existir en el espacio y estar activo. */
  async findActiveOrFail(id: string, workspaceId: string) {
    const project = await this.findOneOrFail(id, workspaceId);
    if (project.archivedAt) throw new ConflictException(ARCHIVED_MESSAGE);
    return project;
  }

  create(workspaceId: string, data: { name: string; description?: string | null }) {
    return this.prisma.$transaction(async (tx) => {
      const maxOrder = await tx.project.aggregate({
        where: { workspaceId },
        _max: { sortOrder: true },
      });
      const sortOrder = (maxOrder._max.sortOrder ?? -1) + 1;
      const project = await tx.project.create({
        data: {
          name: data.name,
          description: data.description ?? null,
          workspaceId,
          sortOrder,
        },
      });
      await tx.taskList.create({
        data: { projectId: project.id, name: 'Tareas', sortOrder: 0 },
      });
      return project;
    });
  }

  async update(
    id: string,
    workspaceId: string,
    data: { name?: string; description?: string | null; sortOrder?: number },
  ) {
    await this.findActiveOrFail(id, workspaceId);
    return this.prisma.project.update({ where: { id }, data });
  }

  /** Lo que se perdería al eliminar el proyecto: sus listas y todas sus tareas (también las completadas). */
  async deletionSummary(id: string, workspaceId: string) {
    const project = await this.prisma.project.findFirst({
      where: { id, workspaceId },
      select: { id: true, name: true, _count: { select: { taskLists: true } } },
    });
    if (!project) throw new NotFoundException('Project not found');
    const [tasks, completedTasks] = await Promise.all([
      this.prisma.task.count({ where: { list: { projectId: id } } }),
      this.prisma.task.count({ where: { list: { projectId: id }, status: 'completed' } }),
    ]);
    return {
      id: project.id,
      name: project.name,
      lists: project._count.taskLists,
      tasks,
      openTasks: tasks - completedTasks,
    };
  }

  /** Lo que se archivaría: para el mensaje de confirmación. */
  async archivePreview(id: string, workspaceId: string) {
    const project = await this.findOneOrFail(id, workspaceId);
    const where = { list: { projectId: id } };
    const [listCount, taskCount, openTaskCount] = await Promise.all([
      this.prisma.taskList.count({ where: { projectId: id } }),
      this.prisma.task.count({ where }),
      this.prisma.task.count({ where: { ...where, status: { not: 'completed' } } }),
    ]);
    return { id: project.id, name: project.name, archived: !!project.archivedAt, listCount, taskCount, openTaskCount };
  }

  /**
   * Archiva el proyecto y marca como archivadas todas sus tareas (no como completadas:
   * conservan su estado). Deja de verse en la barra lateral, las listas inteligentes,
   * las notificaciones y el conector de Claude, pero no se borra nada.
   */
  async archive(id: string, workspaceId: string, userId: string) {
    await this.findActiveOrFail(id, workspaceId);
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.task.updateMany({
        where: { list: { projectId: id }, archivedAt: null },
        // `project`: así, al reactivar, no se restauran las que ya estaban archivadas o canceladas.
        data: { archivedAt: now, archiveReason: 'project' },
      });
      const project = await tx.project.update({
        where: { id },
        data: { archivedAt: now, archivedById: userId },
      });
      return { project, archivedTasks: count };
    });
  }

  /** Reactiva el proyecto y sus tareas tal como estaban. */
  async restore(id: string, workspaceId: string) {
    const current = await this.findOneOrFail(id, workspaceId);
    if (!current.archivedAt) throw new ConflictException('El proyecto ya está activo');
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.task.updateMany({
        where: { list: { projectId: id }, archiveReason: 'project' },
        // Al volver, las tareas pueden avisar de nuevo si vencen o tienen recordatorio.
        data: { archivedAt: null, archiveReason: null },
      });
      const project = await tx.project.update({
        where: { id },
        data: { archivedAt: null, archivedById: null },
      });
      return { project, restoredTasks: count };
    });
  }

  /**
   * Manda el proyecto a la Papelera (30 días). Por seguridad solo se permite con proyectos
   * ya archivados: nadie borra por error un proyecto activo de un solo clic. Solo el dueño
   * del espacio puede hacerlo (lo comprueba el controlador y el conector).
   */
  async remove(id: string, workspaceId: string, userId: string | null = null) {
    const project = await this.findOneOrFail(id, workspaceId);
    if (!project.archivedAt) {
      throw new ConflictException('Solo se pueden eliminar proyectos archivados. Archívalo primero.');
    }
    const summary = await this.deletionSummary(id, workspaceId);
    await this.prisma.project.update({ where: { id }, data: { deletedAt: new Date(), deletedById: userId } });
    return { deleted: true, trashed: true, ...summary };
  }
}
