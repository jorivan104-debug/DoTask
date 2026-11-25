import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';

@Injectable()
export class ProjectsService {
  constructor(
    private prisma: PrismaService,
    private workspaces: WorkspacesService,
  ) {}

  async findByWorkspace(workspaceId: string) {
    await this.workspaces.ensureDefaultHierarchy(workspaceId);
    return this.prisma.project.findMany({
      where: { workspaceId, archivedAt: null },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async findOneOrFail(id: string, workspaceId: string) {
    const project = await this.prisma.project.findFirst({
      where: { id, workspaceId },
      include: {
        links: { orderBy: { sortOrder: 'asc' } },
        // Las listas viajan con el proyecto: la barra lateral no muestra los archivados.
        taskLists: {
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
    await this.findOneOrFail(id, workspaceId);
    return this.prisma.project.update({ where: { id }, data });
  }

  async remove(id: string, workspaceId: string) {
    await this.findOneOrFail(id, workspaceId);
    return this.prisma.project.delete({ where: { id } });
  }

  /** Archiva el proyecto completo: deja de verse en la barra lateral y en las listas inteligentes. */
  async archive(id: string, workspaceId: string) {
    await this.findOneOrFail(id, workspaceId);
    return this.prisma.project.update({ where: { id }, data: { archivedAt: new Date() } });
  }

  async restore(id: string, workspaceId: string) {
    await this.findOneOrFail(id, workspaceId);
    return this.prisma.project.update({ where: { id }, data: { archivedAt: null } });
  }
}
