import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  createLinkedResourceSchema,
  createProjectSchema,
  createStepSchema,
  createTaskListSchema,
  createTaskSchema,
  updateTaskSchema,
  type Recurrence,
} from '@dotask/shared';
import type { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { ProjectsService } from '../projects/projects.service';
import { TaskListsService } from '../task-lists/task-lists.service';
import { TasksService } from '../tasks/tasks.service';
import { LIVE_LIST, toDbDay } from '../tasks/task-view';
import { memberOf } from './mcp-tasks.service';
import { canDeleteProjects, PROJECT_DELETE_FORBIDDEN } from '../trash/trash.rules';
import { TrashService, type TrashKind } from '../trash/trash.service';

/** Valida con los mismos esquemas que la API REST; los errores llegan a Claude como texto legible. */
function parse<S extends z.ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const detail = result.error.issues.map((i) => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; ');
    throw new BadRequestException(`Datos no válidos: ${detail}`);
  }
  return result.data;
}

type Status = 'not_started' | 'in_progress' | 'waiting_on_others' | 'deferred' | 'completed';
type Importance = 'low' | 'normal' | 'high';

export interface CreateTaskArgs {
  listId: string;
  title: string;
  notes?: string;
  startAt?: string;
  dueAt?: string;
  remindAt?: string;
  timezone?: string;
  importance?: Importance;
  status?: Exclude<Status, 'completed'>;
  assignee?: string;
  steps?: string[];
  categories?: string[];
  recurrence?: Recurrence;
  myDay?: string;
  chatUrl?: string;
  chatTitle?: string;
}

export interface UpdateTaskArgs {
  title?: string;
  notes?: string | null;
  startAt?: string | null;
  dueAt?: string | null;
  remindAt?: string | null;
  timezone?: string | null;
  importance?: Importance;
  status?: Status;
  assignee?: string | null;
  recurrence?: Recurrence | null;
  listId?: string;
  categories?: string[];
}

/**
 * Escrituras del conector MCP (scope `tasks:write`). Reutiliza los servicios de la
 * API REST, así que Claude puede hacer exactamente lo que el usuario puede hacer en
 * la app: toda operación comprueba antes la membresía del espacio. Los cambios
 * quedan marcados con `source = claude`. Solo borra con `confirm: true`; sin él
 * devuelve una vista previa de lo que se eliminaría.
 */
@Injectable()
export class McpWriteService {
  constructor(
    private prisma: PrismaService,
    private workspaces: WorkspacesService,
    private projects: ProjectsService,
    private taskLists: TaskListsService,
    private tasks: TasksService,
    private trash: TrashService,
  ) {}

  // --- Papelera y listas archivadas ---

  async listTrash(userId: string, workspaceId: string) {
    const trash = await this.trash.list(workspaceId, userId);
    const by = (b: { displayName: string } | null) => b?.displayName ?? null;
    return {
      projects: trash.projects.map((p) => ({ id: p.id, name: p.name, deleted_by: by(p.deletedBy), days_left: p.daysLeft, lists: p.listCount })),
      lists: trash.lists.map((l) => ({ id: l.id, name: l.name, project: l.project.name, deleted_by: by(l.deletedBy), days_left: l.daysLeft, tasks: l.taskCount })),
      tasks: trash.tasks.map((t) => ({ id: t.id, title: t.title, list: t.list.name, project: t.list.project.name, deleted_by: by(t.deletedBy), days_left: t.daysLeft })),
    };
  }

  async restoreFromTrash(userId: string, workspaceId: string, kind: TrashKind, id: string) {
    return this.trash.restore(workspaceId, userId, kind, id);
  }

  async archiveList(userId: string, listId: string) {
    const list = await this.ownedList(userId, listId);
    const result = await this.taskLists.archive(list.id, list.projectId, userId);
    return { archived: true, list: { id: list.id, name: list.name }, archived_tasks: result.archivedTasks };
  }

  async restoreList(userId: string, listId: string) {
    const list = await this.ownedList(userId, listId);
    const result = await this.taskLists.restore(list.id, list.projectId);
    return { restored: true, list: { id: list.id, name: list.name }, restored_tasks: result.restoredTasks };
  }

  private async ownedList(userId: string, listId: string) {
    const list = await this.prisma.taskList.findFirst({
      where: { id: listId, deletedAt: null, project: { archivedAt: null, workspace: memberOf(userId) } },
      select: { id: true, name: true, projectId: true },
    });
    if (!list) throw new NotFoundException('Lista no encontrada, en la Papelera, de un proyecto archivado o sin acceso');
    return list;
  }

  /** Proyectos activos del espacio con sus listas (los archivados no se muestran). */
  async listProjects(userId: string, workspaceId: string) {
    await this.workspaces.assertMembership(workspaceId, userId);
    const projects = await this.prisma.project.findMany({
      where: { workspaceId, archivedAt: null },
      select: {
        id: true,
        name: true,
        description: true,
        taskLists: { where: LIVE_LIST, select: { id: true, name: true }, orderBy: { sortOrder: 'asc' } },
      },
      orderBy: { sortOrder: 'asc' },
    });
    return projects.map((p) => ({ id: p.id, name: p.name, description: p.description, lists: p.taskLists }));
  }

  /** Miembros del espacio, para elegir responsable de una tarea. */
  async listMembers(userId: string, workspaceId: string) {
    await this.workspaces.assertMembership(workspaceId, userId);
    const members = await this.prisma.workspaceMember.findMany({
      where: { workspaceId },
      select: { role: true, user: { select: { id: true, displayName: true, email: true } } },
      orderBy: { joinedAt: 'asc' },
    });
    return members.map((m) => ({
      user_id: m.user.id,
      name: m.user.displayName,
      email: m.user.email,
      role: m.role,
      is_me: m.user.id === userId,
    }));
  }

  async listCategories(userId: string, workspaceId: string) {
    await this.workspaces.assertMembership(workspaceId, userId);
    return this.prisma.category.findMany({
      where: { workspaceId },
      select: { id: true, name: true, color: true },
      orderBy: { name: 'asc' },
    });
  }

  /** Crea el proyecto con su lista «Tareas», como hace la app. */
  async createProject(userId: string, workspaceId: string, input: { name: string; description?: string }) {
    await this.workspaces.assertMembership(workspaceId, userId);
    const data = parse(createProjectSchema, input);
    const project = await this.projects.create(workspaceId, data);
    const list = await this.prisma.taskList.findFirst({
      where: { projectId: project.id },
      select: { id: true, name: true },
    });
    return {
      id: project.id,
      name: project.name,
      description: project.description,
      workspace_id: workspaceId,
      default_list: list,
    };
  }

  async createList(userId: string, projectId: string, input: { name: string }) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, workspace: memberOf(userId) },
      select: { id: true, name: true, archivedAt: true },
    });
    if (!project) throw new NotFoundException('Proyecto no encontrado o sin acceso');
    if (project.archivedAt) throw new BadRequestException('El proyecto está archivado; el usuario debe reactivarlo en la app.');
    const data = parse(createTaskListSchema, input);
    const list = await this.taskLists.create(projectId, data);
    return { id: list.id, name: list.name, project: { id: project.id, name: project.name } };
  }

  async createTask(userId: string, args: CreateTaskArgs) {
    const list = await this.prisma.taskList.findFirst({
      where: { id: args.listId, ...LIVE_LIST, project: { archivedAt: null, workspace: memberOf(userId) } },
      select: { id: true, project: { select: { workspaceId: true } } },
    });
    if (!list) throw new NotFoundException('Lista no encontrada, archivada, de un proyecto archivado o sin acceso');
    const workspaceId = list.project.workspaceId;

    const data = parse(createTaskSchema, {
      title: args.title,
      notes: args.notes,
      startAt: args.startAt,
      dueAt: args.dueAt,
      remindAt: args.remindAt,
      timezone: args.timezone,
      importance: args.importance,
      status: args.status,
      recurrence: args.recurrence,
      steps: args.steps,
      assigneeId: await this.resolveAssignee(userId, workspaceId, args.assignee),
      categoryIds: await this.resolveCategories(workspaceId, args.categories),
    });
    const task = await this.tasks.create(list.id, workspaceId, data, 'claude');
    if (args.myDay) await this.setMyDay(userId, task.id, args.myDay);
    if (args.chatUrl) await this.linkChat(userId, task.id, args.chatUrl, args.chatTitle);
    return this.summary(userId, task.id);
  }

  async updateTask(userId: string, taskId: string, args: UpdateTaskArgs) {
    const workspaceId = await this.workspaceOfTask(userId, taskId);
    const data = parse(updateTaskSchema, {
      title: args.title,
      notes: args.notes,
      startAt: args.startAt,
      dueAt: args.dueAt,
      remindAt: args.remindAt,
      timezone: args.timezone,
      importance: args.importance,
      status: args.status,
      recurrence: args.recurrence,
      listId: args.listId,
      assigneeId:
        args.assignee === null ? null : await this.resolveAssignee(userId, workspaceId, args.assignee),
      categoryIds: await this.resolveCategories(workspaceId, args.categories),
    });
    const updated = await this.tasks.update(taskId, workspaceId, data, 'claude');
    return { ...(await this.summary(userId, taskId)), next_occurrence_id: updated.nextTaskId };
  }

  /** Marca como completada y, si hay nota, la deja como comentario de Claude. */
  async completeTask(userId: string, taskId: string, note?: string) {
    const workspaceId = await this.workspaceOfTask(userId, taskId);
    const updated = await this.tasks.update(taskId, workspaceId, { status: 'completed' }, 'claude');
    if (note?.trim()) {
      await this.prisma.taskComment.create({
        data: { taskId, userId, body: `🤖 Claude: ${note.trim().slice(0, 4900)}` },
      });
    }
    return {
      ...(await this.summary(userId, taskId)),
      next_occurrence_id: updated.nextTaskId,
      note: 'Si fue un error, se puede deshacer con update_task(status: "not_started").',
    };
  }

  /** Archiva o cancela: la tarea sale de las vistas y queda en «Archivo» de la app. */
  async archiveTask(userId: string, taskId: string, reason: 'archived' | 'cancelled', note?: string) {
    const workspaceId = await this.workspaceOfTask(userId, taskId);
    await this.tasks.archive(taskId, workspaceId, reason, 'claude');
    if (note?.trim()) {
      await this.prisma.taskComment.create({
        data: { taskId, userId, body: `🤖 Claude: ${note.trim().slice(0, 4900)}` },
      });
    }
    return {
      ...(await this.summary(userId, taskId)),
      archived: true,
      reason,
      note: 'Si fue un error, se puede deshacer con restore_task.',
    };
  }

  async restoreTask(userId: string, taskId: string) {
    const workspaceId = await this.workspaceOfTask(userId, taskId);
    await this.tasks.restore(taskId, workspaceId, 'claude');
    return { ...(await this.summary(userId, taskId)), archived: false };
  }

  async addStep(userId: string, taskId: string, title: string) {
    const workspaceId = await this.workspaceOfTask(userId, taskId);
    const { title: clean } = parse(createStepSchema, { title });
    const step = await this.tasks.addStep(taskId, workspaceId, clean);
    return { id: step.id, title: step.title, checked: step.isChecked, task_id: taskId };
  }

  async setStepChecked(userId: string, taskId: string, stepId: string, checked: boolean) {
    const workspaceId = await this.workspaceOfTask(userId, taskId);
    const step = await this.tasks.updateStep(taskId, stepId, workspaceId, { isChecked: checked });
    return { id: step.id, title: step.title, checked: step.isChecked, task_id: taskId };
  }

  /** Agrega (o quita) la tarea de "Mi día" del usuario para la fecha local indicada. */
  async setMyDay(userId: string, taskId: string, day: string, remove = false) {
    await this.workspaceOfTask(userId, taskId);
    if (remove) {
      await this.prisma.myDayEntry.deleteMany({ where: { userId, taskId } });
      return { task_id: taskId, in_my_day: false };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BadRequestException('day debe tener el formato AAAA-MM-DD');
    await this.prisma.myDayEntry.upsert({
      where: { userId_taskId: { userId, taskId } },
      create: { userId, taskId, day: toDbDay(day) },
      update: { day: toDbDay(day) },
    });
    return { task_id: taskId, in_my_day: true, day };
  }

  /** Vincula la tarea con un chat de claude.ai (recurso vinculado "Claude"). */
  async linkChat(userId: string, taskId: string, chatUrl: string, chatTitle?: string) {
    const workspaceId = await this.workspaceOfTask(userId, taskId);
    const data = parse(createLinkedResourceSchema, {
      applicationName: 'Claude',
      displayName: chatTitle?.trim() || 'Chat de Claude',
      webUrl: chatUrl,
    });
    const link = await this.tasks.addLink(taskId, workspaceId, data);
    return { id: link.id, task_id: taskId, title: link.displayName, url: link.webUrl };
  }

  /**
   * Manda una tarea a la Papelera (se restaura durante 30 días). Sin `confirm` solo
   * describe lo que se eliminaría.
   */
  async deleteTask(userId: string, taskId: string, confirm: boolean) {
    const workspaceId = await this.workspaceOfTask(userId, taskId);
    const preview = await this.summary(userId, taskId);
    if (!confirm) {
      return {
        preview: true,
        will_delete: preview,
        note: 'No se borró nada. Pide confirmación al usuario y vuelve a llamar con confirm: true. Irá a la Papelera (30 días).',
      };
    }
    await this.tasks.remove(taskId, workspaceId, userId, 'claude');
    return {
      deleted: true,
      in_trash: true,
      task: { id: preview.id, title: preview.title, location: preview.location },
      note: 'Está en la Papelera: se puede restaurar durante 30 días con restore_from_trash.',
    };
  }

  /**
   * Manda un proyecto archivado a la Papelera con todas sus listas y tareas. Solo el
   * dueño del espacio. Sin `confirm` solo cuenta lo que se eliminaría.
   */
  async deleteProject(userId: string, projectId: string, confirm: boolean) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, workspace: memberOf(userId) },
      select: { id: true, workspaceId: true, archivedAt: true },
    });
    if (!project) throw new NotFoundException('Proyecto no encontrado o sin acceso');
    const member = await this.workspaces.assertMembership(project.workspaceId, userId);
    if (!canDeleteProjects(member.role)) return { deleted: false, note: PROJECT_DELETE_FORBIDDEN };
    // Igual que en la app: solo se eliminan proyectos archivados (el usuario lo archiva en la app).
    if (!project.archivedAt) {
      return {
        deleted: false,
        note: 'Solo se pueden eliminar proyectos archivados. Pide al usuario que lo archive primero en la app (menú «⋯» del proyecto → Archivar proyecto).',
      };
    }
    if (!confirm) {
      const summary = await this.projects.deletionSummary(project.id, project.workspaceId);
      return {
        preview: true,
        will_delete: {
          project: summary.name,
          lists: summary.lists,
          tasks: summary.tasks,
          open_tasks: summary.openTasks,
        },
        note: 'No se borró nada. Muestra estas cifras al usuario, pide confirmación y vuelve a llamar con confirm: true. Irá a la Papelera (30 días).',
      };
    }
    const result = await this.projects.remove(project.id, project.workspaceId, userId);
    return {
      deleted: true,
      in_trash: true,
      project: result.name,
      lists: result.lists,
      tasks: result.tasks,
      open_tasks: result.openTasks,
    };
  }

  private async summary(userId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId },
      select: {
        id: true,
        title: true,
        status: true,
        importance: true,
        dueAt: true,
        remindAt: true,
        recurrence: true,
        assignee: { select: { displayName: true, email: true } },
        steps: { select: { id: true, title: true, isChecked: true }, orderBy: { sortOrder: 'asc' } },
        myDayEntries: { where: { userId }, select: { day: true } },
        list: { select: { id: true, name: true, project: { select: { name: true } } } },
      },
    });
    if (!task) throw new NotFoundException('Tarea no encontrada');
    return {
      id: task.id,
      title: task.title,
      status: task.status,
      importance: task.importance,
      due_at: task.dueAt,
      remind_at: task.remindAt,
      recurrence: task.recurrence,
      my_day: task.myDayEntries[0]?.day.toISOString().slice(0, 10) ?? null,
      assignee: task.assignee,
      steps: task.steps.map((s) => ({ id: s.id, title: s.title, checked: s.isChecked })),
      location: { project: task.list.project.name, list: task.list.name, list_id: task.list.id },
    };
  }

  private async workspaceOfTask(userId: string, taskId: string) {
    const { workspaceId } = await this.workspaces.assertTaskAccess(taskId, userId);
    return workspaceId;
  }

  /** Nombres de categoría del espacio (sin distinguir mayúsculas). */
  private async resolveCategories(workspaceId: string, names?: string[]) {
    if (!names) return undefined;
    if (names.length === 0) return [];
    const categories = await this.prisma.category.findMany({
      where: { workspaceId },
      select: { id: true, name: true },
    });
    return names.map((name) => {
      const found = categories.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
      if (!found) {
        throw new BadRequestException(
          `No existe la categoría «${name}». Usa list_categories para ver las disponibles.`,
        );
      }
      return found.id;
    });
  }

  /** `me`, un correo o un user_id; siempre debe ser miembro del espacio. */
  private async resolveAssignee(userId: string, workspaceId: string, assignee?: string) {
    const value = assignee?.trim();
    if (!value) return undefined;
    if (value.toLowerCase() === 'me') return userId;
    const member = await this.prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        user: value.includes('@') ? { email: { equals: value, mode: 'insensitive' } } : { id: value },
      },
      select: { userId: true },
    });
    if (!member) {
      throw new BadRequestException(
        'El responsable no es miembro de este espacio. Usa list_members para ver quién puede ser asignado.',
      );
    }
    return member.userId;
  }
}
