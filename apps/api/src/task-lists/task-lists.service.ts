import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { LIVE_LIST } from '../tasks/task-view';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class TaskListsService {
  constructor(private prisma: PrismaService) {}

  findByProject(projectId: string) {
    return this.prisma.taskList.findMany({
      where: { projectId, ...LIVE_LIST },
      orderBy: { sortOrder: 'asc' },
    });
  }

  /** Una lista visible (ni archivada ni en la Papelera) del proyecto. */
  async findOneOrFail(id: string, projectId: string) {
    const list = await this.prisma.taskList.findFirst({
      where: { id, projectId, ...LIVE_LIST },
    });
    if (!list) throw new NotFoundException('TaskList not found');
    return list;
  }

  create(projectId: string, data: { name: string }) {
    return this.prisma.$transaction(async (tx) => {
      const maxOrder = await tx.taskList.aggregate({
        where: { projectId },
        _max: { sortOrder: true },
      });
      const sortOrder = (maxOrder._max.sortOrder ?? -1) + 1;
      return tx.taskList.create({
        data: { name: data.name, projectId, sortOrder },
      });
    });
  }

  async update(
    id: string,
    projectId: string,
    data: { name?: string; sortOrder?: number },
  ) {
    await this.findOneOrFail(id, projectId);
    return this.prisma.taskList.update({ where: { id }, data });
  }

  /**
   * Archiva la lista: sale de la barra lateral y sus tareas se archivan con ella
   * (motivo `list`, solo lectura); vuelven tal como estaban al restaurarla.
   */
  async archive(id: string, projectId: string, userId: string) {
    await this.findOneOrFail(id, projectId);
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.task.updateMany({
        where: { listId: id, archivedAt: null },
        data: { archivedAt: now, archiveReason: 'list' },
      });
      const list = await tx.taskList.update({ where: { id }, data: { archivedAt: now, archivedById: userId } });
      return { list, archivedTasks: count };
    });
  }

  async restore(id: string, projectId: string) {
    const list = await this.prisma.taskList.findFirst({ where: { id, projectId, deletedAt: null } });
    if (!list) throw new NotFoundException('TaskList not found');
    if (!list.archivedAt) throw new ConflictException('La lista ya está activa');
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.task.updateMany({
        where: { listId: id, archiveReason: 'list' },
        data: { archivedAt: null, archiveReason: null },
      });
      const restored = await tx.taskList.update({ where: { id }, data: { archivedAt: null, archivedById: null } });
      return { list: restored, restoredTasks: count };
    });
  }

  /** Manda la lista (activa o archivada) a la Papelera con sus tareas. */
  async remove(id: string, projectId: string, userId: string) {
    const list = await this.prisma.taskList.findFirst({ where: { id, projectId, deletedAt: null } });
    if (!list) throw new NotFoundException('TaskList not found');
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.task.updateMany({
        where: { listId: id, archivedAt: null },
        data: { archivedAt: now, archiveReason: 'list' },
      });
      await tx.taskList.update({ where: { id }, data: { deletedAt: now, deletedById: userId } });
      return { id, trashed: true, tasks: count };
    });
  }
}
