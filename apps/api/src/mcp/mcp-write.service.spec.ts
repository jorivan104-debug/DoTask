import { BadRequestException } from '@nestjs/common';
import type { TrashService } from '../trash/trash.service';
import { McpWriteService } from './mcp-write.service';
import { toRecurrence } from './mcp-server.factory';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { ProjectsService } from '../projects/projects.service';
import { TaskListsService } from '../task-lists/task-lists.service';
import { TasksService } from '../tasks/tasks.service';

const CAT = '55555555-5555-4555-8555-555555555555';

describe('McpWriteService', () => {
  const prisma = {
    taskComment: { create: jest.fn() },
    task: { findFirst: jest.fn() },
    project: { findFirst: jest.fn() },
    category: { findMany: jest.fn() },
    myDayEntry: { upsert: jest.fn(), deleteMany: jest.fn() },
  };
  const workspaces = { assertTaskAccess: jest.fn(), assertMembership: jest.fn() };
  const tasks = { update: jest.fn(), addLink: jest.fn(), archive: jest.fn(), restore: jest.fn(), remove: jest.fn() };
  const projects = { deletionSummary: jest.fn(), remove: jest.fn() };
  const service = new McpWriteService(
    prisma as unknown as PrismaService,
    workspaces as unknown as WorkspacesService,
    projects as unknown as ProjectsService,
    {} as TaskListsService,
    tasks as unknown as TasksService,
    {} as TrashService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    workspaces.assertTaskAccess.mockResolvedValue({ workspaceId: 'ws-1' });
    workspaces.assertMembership.mockResolvedValue({ role: 'owner' });
    tasks.update.mockResolvedValue({ nextTaskId: null });
    prisma.task.findFirst.mockResolvedValue({
      id: 't1',
      title: 'Informe',
      status: 'completed',
      importance: 'normal',
      dueAt: null,
      remindAt: null,
      recurrence: null,
      assignee: null,
      steps: [],
      myDayEntries: [],
      list: { id: 'l1', name: 'Tareas', project: { name: 'Web' } },
    });
  });

  it('completa como Claude y deja la nota como comentario', async () => {
    await service.completeTask('u1', 't1', 'Enviado al cliente');
    expect(tasks.update).toHaveBeenCalledWith('t1', 'ws-1', { status: 'completed' }, 'claude');
    expect(prisma.taskComment.create).toHaveBeenCalledWith({
      data: { taskId: 't1', userId: 'u1', body: '🤖 Claude: Enviado al cliente' },
    });
  });

  it('cancela como Claude, deja constancia y explica cómo deshacerlo', async () => {
    const result = await service.archiveTask('u1', 't1', 'cancelled', 'El cliente lo descartó');
    expect(tasks.archive).toHaveBeenCalledWith('t1', 'ws-1', 'cancelled', 'claude');
    expect(prisma.taskComment.create).toHaveBeenCalledWith({
      data: { taskId: 't1', userId: 'u1', body: '🤖 Claude: El cliente lo descartó' },
    });
    expect(result).toMatchObject({ archived: true, reason: 'cancelled' });
    expect(result.note).toContain('restore_task');
  });

  it('restaura como Claude solo tareas a las que el usuario tiene acceso', async () => {
    await service.restoreTask('u1', 't1');
    expect(workspaces.assertTaskAccess).toHaveBeenCalledWith('t1', 'u1');
    expect(tasks.restore).toHaveBeenCalledWith('t1', 'ws-1', 'claude');
  });

  it('delete_task sin confirm no borra y devuelve una vista previa', async () => {
    const res = await service.deleteTask('u1', 't1', false);
    expect(tasks.remove).not.toHaveBeenCalled();
    expect(res).toMatchObject({ preview: true, will_delete: { id: 't1', title: 'Informe' } });
  });

  it('delete_task con confirm borra la tarea en su espacio', async () => {
    const res = await service.deleteTask('u1', 't1', true);
    expect(tasks.remove).toHaveBeenCalledWith('t1', 'ws-1', 'u1', 'claude');
    expect(res).toMatchObject({ deleted: true, task: { id: 't1', title: 'Informe' } });
  });

  it('delete_project: solo el dueño del espacio', async () => {
    prisma.project.findFirst.mockResolvedValue({ id: 'p1', workspaceId: 'ws-1', archivedAt: new Date() });
    workspaces.assertMembership.mockResolvedValue({ role: 'member' });
    await expect(service.deleteProject('u1', 'p1', true)).resolves.toMatchObject({ deleted: false });
    expect(projects.remove).not.toHaveBeenCalled();
  });

  it('delete_project sin confirm solo cuenta lo que se perdería', async () => {
    prisma.project.findFirst.mockResolvedValue({ id: 'p1', workspaceId: 'ws-1', archivedAt: new Date() });
    projects.deletionSummary.mockResolvedValue({ id: 'p1', name: 'Web', lists: 2, tasks: 7, openTasks: 3 });
    const res = await service.deleteProject('u1', 'p1', false);
    expect(projects.remove).not.toHaveBeenCalled();
    expect(res).toMatchObject({ preview: true, will_delete: { project: 'Web', lists: 2, tasks: 7, open_tasks: 3 } });
  });

  it('delete_project con confirm borra y no toca proyectos ajenos', async () => {
    prisma.project.findFirst.mockResolvedValue({ id: 'p1', workspaceId: 'ws-1', archivedAt: new Date() });
    projects.remove.mockResolvedValue({ deleted: true, id: 'p1', name: 'Web', lists: 2, tasks: 7, openTasks: 3 });
    await expect(service.deleteProject('u1', 'p1', true)).resolves.toMatchObject({ deleted: true, in_trash: true, project: 'Web' });
    expect(projects.remove).toHaveBeenCalledWith('p1', 'ws-1', 'u1');

    prisma.project.findFirst.mockResolvedValue(null);
    projects.remove.mockClear();
    await expect(service.deleteProject('u1', 'otro', true)).rejects.toThrow('Proyecto no encontrado');
    expect(projects.remove).not.toHaveBeenCalled();
  });

  it('delete_project no borra un proyecto activo: pide archivarlo primero', async () => {
    prisma.project.findFirst.mockResolvedValue({ id: 'p1', workspaceId: 'ws-1', archivedAt: null });
    const res = await service.deleteProject('u1', 'p1', true);
    expect(projects.remove).not.toHaveBeenCalled();
    expect(res).toMatchObject({ deleted: false });
    expect(res.note).toContain('archiv');
  });

  it('solo vincula chats de claude.ai', async () => {
    await expect(service.linkChat('u1', 't1', 'https://otro.example/chat/1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(tasks.addLink).not.toHaveBeenCalled();
    tasks.addLink.mockResolvedValue({ id: 'r1', displayName: 'Plan', webUrl: 'https://claude.ai/chat/abc' });
    await service.linkChat('u1', 't1', 'https://claude.ai/chat/abc', 'Plan');
    expect(tasks.addLink).toHaveBeenCalledWith('t1', 'ws-1', {
      applicationName: 'Claude',
      displayName: 'Plan',
      webUrl: 'https://claude.ai/chat/abc',
    });
  });

  it('resuelve categorías por nombre y avisa si no existen', async () => {
    prisma.category.findMany.mockResolvedValue([{ id: CAT, name: 'Trabajo' }]);
    await service.updateTask('u1', 't1', { categories: ['trabajo'] });
    expect(tasks.update.mock.calls[0][2]).toMatchObject({ categoryIds: [CAT] });
    await expect(service.updateTask('u1', 't1', { categories: ['Casa'] })).rejects.toThrow('Casa');
  });

  it('Mi día exige la fecha local AAAA-MM-DD', async () => {
    await expect(service.setMyDay('u1', 't1', 'mañana')).rejects.toBeInstanceOf(BadRequestException);
    await service.setMyDay('u1', 't1', '2026-11-20');
    expect(prisma.myDayEntry.upsert).toHaveBeenCalled();
  });
});

describe('toRecurrence', () => {
  it('traduce la forma plana de Claude al patrón de To Do', () => {
    expect(toRecurrence({ type: 'monthly', interval: 2, occurrences: 6 })).toEqual({
      pattern: { type: 'monthly', interval: 2 },
      range: { type: 'numbered', numberOfOccurrences: 6 },
    });
    expect(toRecurrence({ type: 'weekly', days_of_week: ['monday'], end_date: '2027-01-31' })).toEqual({
      pattern: { type: 'weekly', interval: 1, daysOfWeek: ['monday'] },
      range: { type: 'endDate', endDate: '2027-01-31' },
    });
    expect(toRecurrence(null)).toBeNull();
    expect(toRecurrence(undefined)).toBeUndefined();
  });
});
