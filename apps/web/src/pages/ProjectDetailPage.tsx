import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Archive, ArchiveRestore, FolderOpen, Trash2 } from 'lucide-react';
import { useProject, useUpdateProject } from '../hooks/useWorkspaceResources';
import { useNavigation } from '../hooks/useSmartLists';
import ProjectListsSection from '../components/project/ProjectListsSection';
import ProjectLinksSection from '../components/project/ProjectLinksSection';
import ActionMenu from '../components/common/ActionMenu';
import { useProjectLifecycle } from '../hooks/useArchive';
import { formatShortDate } from '../lib/day';
import { showUndo } from '../lib/undo';

/** Proyecto: nombre, descripción, listas y enlaces. */
export default function ProjectDetailPage() {
  const { workspaceId, projectId } = useParams<{ workspaceId: string; projectId: string }>();
  const projectQ = useProject(workspaceId, projectId);
  const navQ = useNavigation(workspaceId);
  const updateProject = useUpdateProject(workspaceId, projectId);
  const [desc, setDesc] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const navigate = useNavigate();
  const lifecycle = useProjectLifecycle(workspaceId);

  const project = projectQ.data;
  const archived = !!project?.archivedAt;
  // Un proyecto archivado no está en la barra lateral: sus listas vienen con el proyecto.
  const lists =
    navQ.data?.find((p) => p.id === projectId)?.lists ??
    (project?.taskLists ?? []).map((l) => ({ id: l.id, name: l.name, openCount: l._count.tasks }));
  const openTasks = lists.reduce((sum, l) => sum + l.openCount, 0);

  if (!workspaceId || !projectId) return null;
  if (projectQ.isPending) return <p className="p-8 text-sm text-gray-500">Cargando proyecto…</p>;
  if (projectQ.isError || !project) return <p className="p-8 text-sm text-red-600">No se pudo cargar el proyecto.</p>;

  const saveName = async () => {
    const value = (name ?? '').trim();
    if (value && value !== project.name) await updateProject.mutateAsync({ name: value });
    setName(null);
  };

  const saveDesc = async () => {
    const value = (desc ?? '').trim() || null;
    if (desc !== null && value !== project.description) await updateProject.mutateAsync({ description: value });
    setDesc(null);
  };

  const workspaceRoot = `/workspaces/${workspaceId}`;
  const projectActions = [
    {
      label: 'Archivar proyecto',
      icon: Archive,
      hidden: archived,
      onSelect: async () => {
        await lifecycle.archive.mutateAsync(project.id);
        navigate(workspaceRoot);
        showUndo(`«${project.name}» se archivó con sus listas`, () => lifecycle.restore.mutateAsync(project.id));
      },
    },
    {
      label: 'Restaurar proyecto',
      icon: ArchiveRestore,
      hidden: !archived,
      onSelect: async () => {
        await lifecycle.restore.mutateAsync(project.id);
        showUndo(`«${project.name}» volvió a la barra lateral`);
      },
    },
    {
      label: 'Eliminar proyecto',
      icon: Trash2,
      danger: true,
      confirm: `¿Eliminar «${project.name}» para siempre? Se borran ${lists.length} ${
        lists.length === 1 ? 'lista' : 'listas'
      } y todas sus tareas (${openTasks} pendientes). No se puede deshacer. Si solo quieres ocultarlo, archívalo.`,
      onSelect: async () => {
        await lifecycle.remove.mutateAsync(project.id);
        navigate(workspaceRoot);
        showUndo(`«${project.name}» se eliminó`);
      },
    },
  ];

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 md:px-8">
      {archived && (
        <div className="mb-4 flex items-center gap-3 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">
          <Archive className="h-4 w-4 shrink-0" aria-hidden />
          <span className="flex-1">
            Proyecto archivado el {formatShortDate(project.archivedAt!)}. No aparece en la barra lateral ni en Mi día.
          </span>
          <button
            type="button"
            onClick={() => void projectActions[1].onSelect()}
            className="inline-flex shrink-0 items-center gap-1 font-semibold hover:underline"
          >
            <ArchiveRestore className="h-4 w-4" aria-hidden />
            Restaurar
          </button>
        </div>
      )}
      <header className="flex items-center gap-3">
        <FolderOpen className="h-7 w-7 shrink-0 text-blue-500" aria-hidden />
        <input
          value={name ?? project.name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => void saveName()}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          aria-label="Nombre del proyecto"
          className="min-w-0 flex-1 rounded-md bg-transparent px-1 text-2xl font-semibold text-gray-900 hover:bg-white focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
        <ActionMenu label={`Acciones del proyecto ${project.name}`} items={projectActions} />
      </header>

      <section className="mt-6">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Descripción</h2>
        <textarea
          value={desc ?? project.description ?? ''}
          onChange={(e) => setDesc(e.target.value)}
          onBlur={() => void saveDesc()}
          rows={3}
          placeholder="Añade una descripción al proyecto…"
          className="w-full resize-y rounded-md border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
      </section>

      <ProjectListsSection workspaceId={workspaceId} projectId={projectId} lists={lists} />
      <ProjectLinksSection workspaceId={workspaceId} projectId={projectId} />
    </div>
  );
}
