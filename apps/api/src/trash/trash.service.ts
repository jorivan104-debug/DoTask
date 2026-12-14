import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { canDeleteProjects, daysLeft, PROJECT_DELETE_FORBIDDEN, purgeBefore, reasonOnReturn } from './trash.rules';

const BY = { select: { id: true, displayName: true } } as const;
const PURGE_EVERY_MS = 60 * 60 * 1000;

export type TrashKind = 'task' | 'list' | 'project';

/**
 * Papelera del espacio: tareas, listas y proyectos eliminados. Se restauran durante
 * 30 días; después (o al eliminarlos definitivamente) se borran en cascada.
 */
@Injectable()
export class TrashService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TrashService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private prisma: PrismaService,
    private workspaces: WorkspacesService,
    private config: ConfigService,
  ) {}

  onModuleInit() {
    if (this.config.get('NODE_ENV') === 'test' || this.config.get('TRASH_PURGE_ENABLED') === 'false') return;
    this.timer = setInterval(() => void this.purgeExpired().catch((e: Error) => this.logger.error(e.message)), PURGE_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Lo que hay en la Papelera. Lo que vuelve con su lista o proyecto no sale por separado. */
  async list(workspaceId: string, userId: string, now = new Date()) {
    const member = await this.workspaces.assertMembership(workspaceId, userId);
    const [projects, lists, tasks] = await Promise.all([
      this.prisma.project.findMany({
        where: { workspaceId, deletedAt: { not: null } },
        select: { id: true, name: true, deletedAt: true, deletedBy: BY, _count: { select: { taskLists: true } } },
        orderBy: { deletedAt: 'desc' },
        take: 200,
      }),
      this.prisma.taskList.findMany({
        where: { deletedAt: { not: null }, project: { workspaceId, deletedAt: null } },
        select: { id: true, name: true, deletedAt: true, deletedBy: BY, project: { select: { id: true, name: true } }, _count: { select: { tasks: true } } },
        orderBy: { deletedAt: 'desc' },
        take: 200,
      }),
      this.prisma.task.findMany({
        where: { deletedAt: { not: null }, list: { deletedAt: null, project: { workspaceId, deletedAt: null } } },
        select: {
          id: true,
          title: true,
          status: true,
          deletedAt: true,
          deletedBy: BY,
          list: { select: { id: true, name: true, project: { select: { id: true, name: true } } } },
        },
        orderBy: { deletedAt: 'desc' },
        take: 500,
      }),
    ]);
    const withDays = <T extends { deletedAt: Date | null }>(item: T) => ({ ...item, daysLeft: daysLeft(item.deletedAt!, now) });
    return {
      canDeleteProjects: canDeleteProjects(member.role),
      projects: projects.map(({ _count, ...p }) => withDays({ ...p, listCount: _count.taskLists })),
      lists: lists.map(({ _count, ...l }) => withDays({ ...l, taskCount: _count.tasks })),
      tasks: tasks.map(withDays),
    };
  }

  async restore(workspaceId: string, userId: string, kind: TrashKind, id: string) {
    await this.workspaces.assertMembership(workspaceId, userId);
    if (kind === 'task') return this.restoreTask(workspaceId, id);
    if (kind === 'list') return this.restoreList(workspaceId, id);
    return this.restoreProject(workspaceId, id);
  }

  /** Eliminar definitivamente (no se puede deshacer). Los proyectos, solo el dueño. */
  async purge(workspaceId: string, userId: string, kind: TrashKind, id: string) {
    const member = await this.workspaces.assertMembership(workspaceId, userId);
    if (kind === 'task') {
      const { count } = await this.prisma.task.deleteMany({ where: { id, deletedAt: { not: null }, list: { project: { workspaceId } } } });
      if (!count) throw new NotFoundException('No está en la Papelera');
    } else if (kind === 'list') {
      const { count } = await this.prisma.taskList.deleteMany({ where: { id, deletedAt: { not: null }, project: { workspaceId } } });
      if (!count) throw new NotFoundException('No está en la Papelera');
    } else {
      if (!canDeleteProjects(member.role)) throw new ForbiddenException(PROJECT_DELETE_FORBIDDEN);
      const { count } = await this.prisma.project.deleteMany({ where: { id, workspaceId, deletedAt: { not: null } } });
      if (!count) throw new NotFoundException('No está en la Papelera');
    }
    return { id, deleted: true };
  }

  /** Vacía la Papelera. Quien no es dueño vacía tareas y listas; los proyectos se quedan. */
  async empty(workspaceId: string, userId: string) {
    const member = await this.workspaces.assertMembership(workspaceId, userId);
    const includeProjects = canDeleteProjects(member.role);
    return this.prisma.$transaction(async (tx) => {
      const tasks = await tx.task.deleteMany({ where: { deletedAt: { not: null }, list: { project: { workspaceId } } } });
      const lists = await tx.taskList.deleteMany({ where: { deletedAt: { not: null }, project: { workspaceId } } });
      const projects = includeProjects
        ? await tx.project.deleteMany({ where: { workspaceId, deletedAt: { not: null } } })
        : { count: 0 };
      return { tasks: tasks.count, lists: lists.count, projects: projects.count, keptProjects: !includeProjects };
    });
  }

  /** Purga lo que lleva más de 30 días en la Papelera, en todos los espacios. */
  async purgeExpired(now = new Date()) {
    const before = purgeBefore(now);
    const [tasks, lists, projects] = await this.prisma.$transaction([
      this.prisma.task.deleteMany({ where: { deletedAt: { lt: before } } }),
      this.prisma.taskList.deleteMany({ where: { deletedAt: { lt: before } } }),
      this.prisma.project.deleteMany({ where: { deletedAt: { lt: before } } }),
    ]);
    const total = tasks.count + lists.count + projects.count;
    if (total) this.logger.log(`Papelera: purgados ${tasks.count} tareas, ${lists.count} listas y ${projects.count} proyectos`);
    return { tasks: tasks.count, lists: lists.count, projects: projects.count };
  }

  private async restoreTask(workspaceId: string, id: string) {
    const task = await this.prisma.task.findFirst({
      where: { id, deletedAt: { not: null }, list: { project: { workspaceId } } },
      select: { id: true, list: { select: { archivedAt: true, deletedAt: true, project: { select: { archivedAt: true, deletedAt: true } } } } },
    });
    if (!task) throw new NotFoundException('No está en la Papelera');
    if (task.list.project.deletedAt || task.list.deletedAt) {
      throw new ConflictException('Su lista o su proyecto también están en la Papelera: restáuralos primero.');
    }
    const reason = reasonOnReturn(task.list);
    await this.prisma.task.update({
      where: { id },
      data: { deletedAt: null, deletedById: null, archiveReason: reason, archivedAt: reason ? new Date() : null },
    });
    return { id, restored: true, archivedWith: reason };
  }

  private async restoreList(workspaceId: string, id: string) {
    const list = await this.prisma.taskList.findFirst({
      where: { id, deletedAt: { not: null }, project: { workspaceId } },
      select: { id: true, archivedAt: true, project: { select: { archivedAt: true, deletedAt: true } } },
    });
    if (!list) throw new NotFoundException('No está en la Papelera');
    if (list.project.deletedAt) throw new ConflictException('Su proyecto también está en la Papelera: restáuralo primero.');
    return this.prisma.$transaction(async (tx) => {
      await tx.taskList.update({ where: { id }, data: { deletedAt: null, deletedById: null } });
      // Si la lista sigue archivada, sus tareas siguen con ella; si no, vuelven (o quedan con su proyecto archivado).
      if (!list.archivedAt) {
        const reason = list.project.archivedAt ? 'project' : null;
        await tx.task.updateMany({
          where: { listId: id, archiveReason: 'list' },
          data: reason ? { archiveReason: reason } : { archivedAt: null, archiveReason: null },
        });
      }
      return { id, restored: true, archived: !!list.archivedAt || !!list.project.archivedAt };
    });
  }

  /** Un proyecto vuelve de la Papelera a «Archivo» (se eliminó estando archivado). */
  private async restoreProject(workspaceId: string, id: string) {
    const { count } = await this.prisma.project.updateMany({
      where: { id, workspaceId, deletedAt: { not: null } },
      data: { deletedAt: null, deletedById: null },
    });
    if (!count) throw new NotFoundException('No está en la Papelera');
    return { id, restored: true, archived: true };
  }
}
